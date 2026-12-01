/**
 * The written complaint to the organisation: the step after a request
 * that was not answered in time or was refused, and the step the regulator
 * asks for before a complaint to the regulator itself.
 *
 * The complaint is a letter kept with the same request, sealed. Nothing
 * here sends anything: the person sends it and then says so.
 */
import 'server-only'
import { addDays, daysBetween } from '@/lib/dates'
import { getProfileById } from '@/lib/db/repositories/profiles'
import {
  changeRequest,
  getRequest,
  type DisclosedDetail,
  type RequestComplaint,
  type RequestLetter,
  type RequestRecord,
} from '@/lib/db/repositories/requests'
import {
  getBroker,
  getRulePack,
  letterChannels,
  regimeOf,
  type BrokerEntry,
  type RulePack,
} from '@/lib/registry'
import type { UnlockedVault } from '@/lib/vault'
import { disclosedDetails } from './disclosed'
import { hasVisibleText } from './letter-text'
import { EVENT_TYPES, complaintOffered, latestDate } from './lifecycle'
import type { Clock } from './prepare'
import { NOTE_MAX_LENGTH, laterDateProblem, tidyText, trackable } from './replies'
import { getComplaintTemplate } from './templates'

/** The longest reason a complaint takes. */
export const REASON_MAX_LENGTH = NOTE_MAX_LENGTH

/** States in which a complaint can still be sent. */
const OPEN: readonly string[] = ['sent', 'acknowledged', 'action_required', 'refused']

/** Replies that came from the organisation. */
const RESPONSES: readonly string[] = ['acknowledged', 'action_required', 'refused']

/**
 * Where a complaint about this request goes, or `null` when there is no
 * address for a written complaint.
 *
 * - A letter's complaint goes to the same recipient by the same channel.
 * - A web-form request's complaint goes to the entry's email address if it
 *   has one, else to its postal address. The form itself takes no letter.
 */
export function complaintRecipient(
  request: Pick<RequestRecord, 'channel' | 'letter'>,
  broker: BrokerEntry | null
): Pick<RequestComplaint, 'channel' | 'recipient'> | null {
  const { recipient } = request.letter
  if (request.channel === 'email' && recipient.email) {
    return { channel: 'email', recipient: { name: recipient.name, email: recipient.email } }
  }
  if (request.channel === 'post' && recipient.postalAddress) {
    return { channel: 'post', recipient: { name: recipient.name, postalAddress: recipient.postalAddress } }
  }
  if (request.channel !== 'web_form' || !broker) return null

  // Email first, then post; none for an entry that is no longer verified.
  const channel = letterChannels(broker)[0]
  if (!channel) return null
  const name = broker.legal_name ?? broker.name
  return channel.type === 'email'
    ? { channel: 'email', recipient: { name, email: channel.address } }
    : { channel: 'post', recipient: { name, postalAddress: channel.address.trim() } }
}

/** The rule pack of the person the request belongs to, or `null`. */
export async function rulesFor(vault: UnlockedVault, request: Pick<RequestRecord, 'profileId'>): Promise<RulePack | null> {
  const profile = await getProfileById(vault, request.profileId)
  return profile ? getRulePack(regimeOf(profile.jurisdiction)) : null
}

/**
 * What a complaint about this request discloses: exactly what the request
 * disclosed when it was sent. For a request sent before that was recorded,
 * only what every request gives: the name and the contact email.
 */
export async function complaintDetails(
  vault: UnlockedVault,
  request: Pick<RequestRecord, 'profileId' | 'letter'>
): Promise<{ details: DisclosedDetail[]; fullName: string; contactEmail: string } | null> {
  const details =
    request.letter.disclosed ??
    (await disclosedDetails(vault, request)).list.filter((detail) => detail.label === 'Name' || detail.label === 'Email')
  const fullName = details.find((detail) => detail.label === 'Name')?.value
  const contactEmail = details.find((detail) => detail.label === 'Email')?.value
  return fullName && contactEmail ? { details, fullName, contactEmail } : null
}

export type PrepareComplaintFailure =
  | 'not_found'
  /** The request is not overdue and not refused, or its complaint has already been sent. */
  | 'not_offered'
  /** The rule pack has no complaint for this regime or this kind of request. */
  | 'no_template'
  /** The entry gives no email or postal address to write to. */
  | 'no_address'
  /** The details the request disclosed cannot be read back (the profile is gone). */
  | 'no_details'
  | 'reason_required'
  | 'reason_too_long'

export type PrepareComplaintResult =
  | { ok: true; /** False when a complaint was already there and nothing new was written. */ created: boolean }
  | { ok: false; reason: PrepareComplaintFailure }

/**
 * Whether the complaint needs the person's own reason: the organisation
 * has responded, so the letter cannot say that no response came.
 */
export function complaintNeedsReason(events: readonly { type: string }[]): boolean {
  return events.some((event) => RESPONSES.includes(event.type))
}

/**
 * "Prepare a complaint to {broker}": writes the complaint for a request
 * that is overdue on the person's own date, or was refused, and keeps it
 * with the request as a draft. A complaint that is already there is left
 * as it is.
 *
 * When the organisation never responded the letter says so. When it did
 * respond (it refused, or it acknowledged the request and then let the
 * time pass) the person must say why that does not resolve the request,
 * and the letter gives the date of the organisation's latest response.
 */
export async function prepareComplaint(
  vault: UnlockedVault,
  id: string,
  input: { reason?: string },
  clock: Clock
): Promise<PrepareComplaintResult> {
  const found = await getRequest(vault, id)
  if (!found) return { ok: false, reason: 'not_found' }
  if (found.letter.complaint) return { ok: true, created: false }

  const request = await trackable(vault, found)
  if (!complaintOffered(request, clock.today) || request.sentAt === null) return { ok: false, reason: 'not_offered' }

  const rules = await rulesFor(vault, request)
  const template = rules?.complaint_template ? getComplaintTemplate(rules.complaint_template) : null
  const responseDays = rules?.complaint_response_days
  if (!template || !responseDays) return { ok: false, reason: 'no_template' }

  const reason = tidyText(input.reason)
  const responded = [...request.events].reverse().find((event) => RESPONSES.includes(event.type))
  if (responded) {
    if (reason.length === 0) return { ok: false, reason: 'reason_required' }
    if (reason.length > REASON_MAX_LENGTH) return { ok: false, reason: 'reason_too_long' }
  }

  const to = complaintRecipient(request, getBroker(request.brokerSlug))
  if (!to) return { ok: false, reason: 'no_address' }

  const disclosed = await complaintDetails(vault, request)
  if (!disclosed) return { ok: false, reason: 'no_details' }

  const written = template.render({
    ref: request.refToken,
    date: clock.today,
    recipientName: to.recipient.name,
    postalAddress: to.recipient.postalAddress,
    fullName: disclosed.fullName,
    contactEmail: disclosed.contactEmail,
    identifiers: disclosed.details,
    kind: request.kind,
    sentDate: request.sentAt,
    basis: responded
      ? { type: 'unsatisfactory', respondedOn: responded.occurredAt, reason }
      : // One less than the days since it was sent, so that "more than" is
        // true on the day itself: 31 days after sending, more than 30 have passed.
        { type: 'no_response', daysPassed: daysBetween(request.sentAt, clock.today) - 1 },
    responseDays,
  })
  if (!written) return { ok: false, reason: 'no_template' }

  const complaint: RequestComplaint = {
    templateId: template.id,
    templateVersion: template.version,
    ...to,
    subject: written.subject,
    body: written.body,
    templateBody: written.body,
    basis: responded ? 'unsatisfactory' : 'no_response',
    ...(responded ? { reason } : {}),
    responseDays,
  }
  const done = await changeRequest(vault, request, { letter: { ...request.letter, complaint } })
  return done ? { ok: true, created: true } : { ok: false, reason: 'not_offered' }
}

/**
 * The reply that has put a complaint out of date, or `null` while the
 * complaint still agrees with the timeline.
 *
 * A complaint written as "I have not received a response" is true only
 * while no reply from the organisation (an acknowledgement, a request for
 * something, a refusal) is recorded. Once one is, the complaint may not be
 * sent as it is: it has to be discarded and written again, which then asks
 * why the reply does not resolve the request. The answer is the latest
 * such reply.
 *
 * A complaint that answers a reply stays in step with the timeline: there
 * is always a reply for it to answer.
 */
export function staleComplaintReply<Event extends { type: string; occurredAt: string }>(
  complaint: Pick<RequestComplaint, 'basis'>,
  events: readonly Event[]
): Event | null {
  if (complaint.basis !== 'no_response') return null
  return [...events].reverse().find((event) => RESPONSES.includes(event.type)) ?? null
}

/** The complaint of a request while it can still be changed: prepared, and not yet sent. */
function draftOf(request: RequestRecord): RequestComplaint | null {
  return request.complaintSentAt === null ? (request.letter.complaint ?? null) : null
}

/**
 * Replaces the subject and body of a complaint that has not been sent.
 * @returns false when there is no such complaint
 */
export async function saveComplaintDraft(
  vault: UnlockedVault,
  id: string,
  wording: { subject: string; body: string }
): Promise<boolean> {
  const request = await getRequest(vault, id)
  const complaint = request ? draftOf(request) : null
  if (!request || !complaint) return false
  return changeRequest(vault, request, { letter: { ...request.letter, complaint: { ...complaint, ...wording } } })
}

/**
 * Throws away a complaint that has not been sent. The request itself is
 * untouched, and another complaint can be prepared.
 * @returns false when there is no such complaint
 */
export async function discardComplaint(vault: UnlockedVault, id: string): Promise<boolean> {
  const request = await getRequest(vault, id)
  if (!request || !draftOf(request)) return false
  const letter: RequestLetter = { ...request.letter }
  delete letter.complaint
  return changeRequest(vault, request, { letter })
}

/** A complaint's sent date that is too early. `earliest` is the first day that can be given. */
export type ComplaintTooEarly =
  /** Before the request was overdue: the organisation still had time to answer it. */
  | 'before_overdue'
  /** Before the refusal the complaint answers. */
  | 'before_refusal'
  /** Before the latest thing already on the request's timeline. */
  | 'before_latest'

export type ComplaintSentFailure =
  | 'not_found'
  /** No complaint has been prepared, or it has already been sent. */
  | 'not_draft'
  /** The request is finished or with the regulator. */
  | 'not_allowed'
  /** The complaint says no response came, and a reply has been recorded since it was written. */
  | 'stale'
  | 'invalid_date'
  | 'future_date'
  | ComplaintTooEarly
  | 'empty_body'

export type ComplaintSentResult =
  | { ok: true }
  | { ok: false; reason: Exclude<ComplaintSentFailure, ComplaintTooEarly> }
  | { ok: false; reason: ComplaintTooEarly; earliest: string }

/**
 * The first day a complaint about this request was allowed, and why not
 * before: for a refused request, the day of the refusal it answers; for
 * any other, the day after the request's due date, when it became overdue.
 * `null` when the request has neither (it was never sent).
 *
 * These are the two conditions under which a complaint is offered
 * (`complaintOffered`), as dates. A complaint dated earlier would start
 * its own response time, and so the regulator's step, before the
 * organisation had run out of time to answer the request.
 */
export function complaintFirstAllowed(
  request: Pick<RequestRecord, 'status' | 'dueAt'> & { events: readonly { type: string; occurredAt: string }[] }
): { earliest: string; reason: 'before_overdue' | 'before_refusal' } | null {
  if (request.status === 'refused') {
    const refusal = [...request.events].reverse().find((event) => event.type === 'refused')
    if (refusal) return { earliest: refusal.occurredAt, reason: 'before_refusal' }
  }
  return request.dueAt === null ? null : { earliest: addDays(request.dueAt, 1), reason: 'before_overdue' }
}

/**
 * "I've sent the complaint": records the day, sets the complaint's own due
 * date (that day plus the response time the complaint states) and adds an
 * event. The stored state does not change: a refused request stays refused.
 *
 * The complaint's basis must agree with the timeline as it is now: one
 * that says no response came is refused once a reply has been recorded
 * (`staleComplaintReply`), whenever it was written and whatever wording
 * the page sends.
 *
 * The day must be on or after the first day a complaint was allowed
 * (`complaintFirstAllowed`), and on or after the latest thing already
 * recorded on the request. The same day is allowed.
 */
export async function markComplaintSent(
  vault: UnlockedVault,
  id: string,
  input: { sentDate: string; subject?: string; body?: string },
  clock: Clock
): Promise<ComplaintSentResult> {
  const found = await getRequest(vault, id)
  if (!found) return { ok: false, reason: 'not_found' }
  const complaint = draftOf(found)
  if (!complaint) return { ok: false, reason: 'not_draft' }
  if (!OPEN.includes(found.status)) return { ok: false, reason: 'not_allowed' }
  const request = await trackable(vault, found)
  if (staleComplaintReply(complaint, request.events)) return { ok: false, reason: 'stale' }

  const problem = laterDateProblem(input.sentDate, null, clock)
  if (problem) return { ok: false, reason: problem === 'too_early' ? 'invalid_date' : problem }
  const allowed = complaintFirstAllowed(request)
  if (!allowed) return { ok: false, reason: 'not_allowed' }
  if (input.sentDate < allowed.earliest) return { ok: false, ...allowed }
  const latest = latestDate(request)
  if (latest !== null && input.sentDate < latest) return { ok: false, reason: 'before_latest', earliest: latest }
  if (input.body !== undefined && !hasVisibleText(input.body)) return { ok: false, reason: 'empty_body' }

  const done = await changeRequest(vault, request, {
    letter: {
      ...request.letter,
      complaint: {
        ...complaint,
        subject: input.subject ?? complaint.subject,
        body: input.body ?? complaint.body,
      },
    },
    complaintSentAt: input.sentDate,
    complaintDueAt: addDays(input.sentDate, complaint.responseDays),
    event: { type: EVENT_TYPES.complaintSent, occurredAt: input.sentDate },
  })
  return done ? { ok: true } : { ok: false, reason: 'not_draft' }
}
