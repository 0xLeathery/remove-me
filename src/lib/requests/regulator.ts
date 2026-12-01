/**
 * The complaint to the regulator: the last step for a request whose
 * complaint to the organisation was not answered in time, or was refused.
 *
 * This is not a letter. It is text under the headings the regulator's own
 * form asks for, built from the request and its timeline, for the person
 * to paste into that form. The app lodges nothing; the person lodges it
 * and then says so.
 *
 * Which regulator, its form and its headings come from the rule pack and
 * the template it names. Nothing about a particular regulator is here.
 */
import 'server-only'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { changeRequest, getRequest, type RequestLetter } from '@/lib/db/repositories/requests'
import { getBroker } from '@/lib/registry'
import type { ProfileVault } from '@/lib/profile/scope'
import { complaintDetails, rulesFor } from './complaint'
import { EVENT_TYPES, latestDate, regulatorReady, type Trackable } from './lifecycle'
import type { Clock } from './prepare'
import { NOTE_MAX_LENGTH, laterDateProblem, tidyText } from './replies'
import { getRegulatorTemplate, type RegulatorSection, type SentHow } from './templates'

/** The longest outcome the person can write. */
export const OUTCOME_MAX_LENGTH = NOTE_MAX_LENGTH

/** Details the request disclosed that are ways to reach the person, besides the contact email. */
const CONTACT_LABELS = ['Phone', 'Address']

/** What the template takes from the timeline: the replies and the complaint. */
const TOLD = ['acknowledged', 'action_required', 'action_done', 'refused', EVENT_TYPES.complaintSent]

export type RegulatorSheet =
  | {
      ok: true
      /** The sections in the regulator's order. */
      sections: RegulatorSection[]
      /** What the regulator is called for short. */
      regulator: string
      /** The regulator's own online form. The app only links to it. */
      formUrl: string
      /** The regulator's pages this follows, and the day they were read. */
      sourceUrls: string[]
      /** The one of them linked beside the sentence about other dispute schemes. */
      schemesUrl: string
      readOn: string
      /** What the page says around the sections. */
      notes: { rule: string; lodgesNothing: string; withdraw: string; schemes: string }
      /** The days the organisation was given to answer the complaint. */
      responseDays: number
      ref: string
      brokerName: string
      /** The day the complaint to the organisation was sent: nothing can have been lodged before it. */
      complaintSentAt: string
      /** True once the person has recorded that they lodged it. The sheet is then a record. */
      lodged: boolean
      lodgedOn?: string
    }
  | { ok: false; reason: 'not_found' | 'not_ready' | 'no_template' }

/**
 * The text for the regulator's complaint form, for one request.
 *
 * `today` decides whether it can be prepared yet: the complaint to the
 * organisation must have been sent, and either its due date has passed or
 * the organisation refused it. Before that the answer is `not_ready`.
 * Once it has been lodged it stays readable as a record.
 */
export async function regulatorComplaint(vault: ProfileVault, id: string, today: string): Promise<RegulatorSheet> {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }

  const events = await listRequestEvents(vault, id)
  const standing: Trackable = { ...request, events }
  const lodgedEvent = events.find((event) => event.type === EVENT_TYPES.escalated)
  const complaint = request.letter.complaint
  if (!complaint || request.complaintSentAt === null || request.sentAt === null) return { ok: false, reason: 'not_ready' }
  if (!lodgedEvent && !regulatorReady(standing, today)) return { ok: false, reason: 'not_ready' }

  const rules = await rulesFor(vault, request)
  const regulator = rules?.regulator_complaint
  const template = regulator ? getRegulatorTemplate(regulator.template) : null
  const disclosed = await complaintDetails(vault, request)
  if (!rules || !regulator || !template || !disclosed) return { ok: false, reason: 'no_template' }

  // Its legal name and site from the registry; the name the letter went to when the entry has gone.
  const broker = getBroker(request.brokerSlug)
  const organisation = broker
    ? { name: broker.legal_name ?? broker.name, site: broker.domains[0] }
    : { name: complaint.recipient.name }

  const { recipient } = request.letter
  const sentHow: SentHow = {
    channel: request.channel,
    to: recipient.email ?? recipient.postalAddress ?? recipient.formUrl,
  }

  const sections = template.render({
    fullName: disclosed.fullName,
    contactEmail: disclosed.contactEmail,
    otherContact: disclosed.details.filter((detail) => CONTACT_LABELS.includes(detail.label)),
    organisation,
    kind: request.kind,
    ref: request.refToken,
    sentDate: request.sentAt,
    sentHow,
    events: events
      .filter((event) => TOLD.includes(event.type))
      .map((event) => ({ type: event.type, date: event.occurredAt, note: event.note })),
    complaint: {
      sentDate: request.complaintSentAt,
      how: { channel: complaint.channel, to: complaint.recipient.email ?? complaint.recipient.postalAddress },
      subject: complaint.subject,
      body: complaint.body,
    },
    complaintResponseDays: complaint.responseDays,
    outcome: request.letter.regulatorOutcome,
  })
  if (!sections) return { ok: false, reason: 'no_template' }

  return {
    ok: true,
    sections,
    regulator: regulator.short_name,
    formUrl: regulator.form_url,
    sourceUrls: regulator.source_urls,
    schemesUrl: regulator.schemes_url,
    readOn: regulator.read_on,
    notes: template.notes(complaint.responseDays),
    responseDays: complaint.responseDays,
    ref: request.refToken,
    brokerName: broker?.name ?? complaint.recipient.name,
    complaintSentAt: request.complaintSentAt,
    lodged: Boolean(lodgedEvent),
    ...(lodgedEvent ? { lodgedOn: lodgedEvent.occurredAt } : {}),
  }
}

async function ready(vault: ProfileVault, id: string, today: string) {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false as const, reason: 'not_found' as const }
  const events = await listRequestEvents(vault, id)
  if (!regulatorReady({ ...request, events }, today)) return { ok: false as const, reason: 'not_ready' as const }
  return { ok: true as const, request, events }
}

/**
 * Keeps the outcome the person wants, in their own words, sealed with the
 * request. Emptied, it goes back to the default wording.
 */
export async function saveOutcome(
  vault: ProfileVault,
  id: string,
  outcome: string,
  clock: Clock
): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'not_ready' | 'too_long' }> {
  const found = await ready(vault, id, clock.today)
  if (!found.ok) return found

  const text = tidyText(outcome)
  if (text.length > OUTCOME_MAX_LENGTH) return { ok: false, reason: 'too_long' }

  const letter: RequestLetter = { ...found.request.letter }
  if (text.length > 0) letter.regulatorOutcome = text
  else delete letter.regulatorOutcome
  const done = await changeRequest(vault, found.request, { letter })
  return done ? { ok: true } : { ok: false, reason: 'not_ready' }
}

export type LodgedFailure =
  | 'not_found'
  | 'not_ready'
  | 'invalid_date'
  | 'future_date'
  | 'before_complaint'
  /** Dated before the latest thing already on the timeline; `earliest` is that day. */
  | 'before_latest'

export type LodgedResult =
  | { ok: true }
  | { ok: false; reason: Exclude<LodgedFailure, 'before_latest'> }
  | { ok: false; reason: 'before_latest'; earliest: string }

/**
 * "I've lodged it": records the day the person lodged their complaint with
 * the regulator. The request moves to `escalated`, with an event.
 *
 * The day may not be before the complaint to the organisation was sent,
 * nor before the latest thing recorded since (the organisation's answer to
 * the complaint). The same day is allowed.
 */
export async function markLodged(
  vault: ProfileVault,
  id: string,
  input: { date: string },
  clock: Clock
): Promise<LodgedResult> {
  const found = await ready(vault, id, clock.today)
  if (!found.ok) return found

  const problem = laterDateProblem(input.date, found.request.complaintSentAt, clock)
  if (problem) return { ok: false, reason: problem === 'too_early' ? 'before_complaint' : problem }
  const latest = latestDate({ sentAt: found.request.sentAt, events: found.events })
  if (latest !== null && input.date < latest) return { ok: false, reason: 'before_latest', earliest: latest }

  const done = await changeRequest(vault, found.request, {
    status: 'escalated',
    event: { type: EVENT_TYPES.escalated, occurredAt: input.date },
  })
  return done ? { ok: true } : { ok: false, reason: 'not_ready' }
}
