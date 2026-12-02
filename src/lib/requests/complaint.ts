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
  writeRequest,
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
import type { ProfileVault } from '@/lib/profile/scope'
import { stillDisclosed } from './as-sent'
import { disclosedDetails } from './disclosed'
import { hasVisibleText } from './letter-text'
import { EVENT_TYPES, complaintOffered, latestDate } from './lifecycle'
import type { Clock } from './prepare'
import { checkRecipient, readdressed, type RecipientCheck, type UpdateRecipientResult } from './recipient'
import { NOTE_MAX_LENGTH, laterDateProblem, tidyText, trackable } from './replies'
import { getComplaintTemplate } from './templates'
import { sameVersion } from './version'

/** The longest reason a complaint takes. */
export const REASON_MAX_LENGTH = NOTE_MAX_LENGTH

/** States in which a complaint can still be sent. */
const OPEN: readonly string[] = ['sent', 'acknowledged', 'action_required', 'refused']

/** Replies that came from the organisation. */
const RESPONSES: readonly string[] = ['acknowledged', 'action_required', 'refused']

/**
 * Where a complaint about this request goes, or `null` when there is no
 * checked address for a written complaint.
 *
 * - A letter's complaint goes to the same recipient by the same channel,
 *   as long as the registry still gives that channel for a verified entry.
 *   When the entry's address has only changed since the request was sent,
 *   the complaint starts with the address the request went to, and its
 *   page shows both (`checkComplaintRecipient`). When the broker has left
 *   the registry, is no longer verified or no longer gives the channel,
 *   there is no address: the stored one is no longer one read from the
 *   company's own site.
 * - A web-form request's complaint goes to the entry's email address if it
 *   has one, else to its postal address. The form itself takes no letter.
 */
export function complaintRecipient(
  request: Pick<RequestRecord, 'channel' | 'kind' | 'letter'>,
  broker: BrokerEntry | null
): Pick<RequestComplaint, 'channel' | 'recipient'> | null {
  const { recipient } = request.letter
  if (request.channel === 'email' || request.channel === 'post') {
    // Any channel of that type will do for a complaint, whatever kinds it takes.
    if (checkRecipient({ channel: request.channel, letter: request.letter }, broker).state === 'unavailable') return null
    if (request.channel === 'email' && recipient.email) {
      return { channel: 'email', recipient: { name: recipient.name, email: recipient.email } }
    }
    if (request.channel === 'post' && recipient.postalAddress) {
      return { channel: 'post', recipient: { name: recipient.name, postalAddress: recipient.postalAddress } }
    }
    return null
  }
  if (request.channel !== 'web_form' || !broker) return null

  // Email first, then post; none for an entry that is no longer verified.
  // An address that takes this kind of request before one that takes other
  // kinds only: a complaint is not a request of a kind, so either will do.
  const channel = letterChannels(broker, request.kind)[0] ?? letterChannels(broker)[0]
  if (!channel) return null
  const name = broker.legal_name ?? broker.name
  return channel.type === 'email'
    ? { channel: 'email', recipient: { name, email: channel.address } }
    : { channel: 'post', recipient: { name, postalAddress: channel.address.trim() } }
}

/** The rule pack of the person the request belongs to, or `null`. */
export async function rulesFor(vault: ProfileVault, request: Pick<RequestRecord, 'profileId'>): Promise<RulePack | null> {
  const profile = await getProfileById(vault, request.profileId)
  return profile ? getRulePack(regimeOf(profile.jurisdiction)) : null
}

/**
 * What a complaint about this request discloses: exactly what the request
 * disclosed when it was sent, which leaves out a detail the person took
 * out of the letter by hand. For a request sent before that was recorded,
 * only what every request gives: the name and the contact email.
 *
 * The name and the contact email are always among them. They identify the
 * sender, and the record of a letter always keeps them (`stillDisclosed`).
 * A record written before that was the rule may lack one; it is then given
 * as the profile has it now, ahead of what the record holds.
 *
 * `null` only when neither the record nor the profile gives a name and a
 * contact email (the profile is gone).
 */
export async function complaintDetails(
  vault: ProfileVault,
  request: Pick<RequestRecord, 'profileId' | 'letter'>
): Promise<{ details: DisclosedDetail[]; fullName: string; contactEmail: string } | null> {
  const isSender = (detail: DisclosedDetail) => detail.label === 'Name' || detail.label === 'Email'
  const recorded = request.letter.disclosed
  let details = recorded ?? []
  if (!['Name', 'Email'].every((label) => details.some((detail) => detail.label === label))) {
    const sender = (await disclosedDetails(vault, request)).list.filter(isSender)
    details = [...sender, ...details.filter((detail) => !isSender(detail))]
  }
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
  /** The registry no longer gives a checked address for the channel the request went by. */
  | 'recipient_unavailable'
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
  vault: ProfileVault,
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
  if (!to) return { ok: false, reason: request.channel === 'web_form' ? 'no_address' : 'recipient_unavailable' }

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
    ...(responded ? { reason, repliesAnswered: responsesIn(request.events).length } : {}),
    responseDays,
  }
  const done = await changeRequest(vault, request, { letter: { ...request.letter, complaint } })
  return done ? { ok: true, created: true } : { ok: false, reason: 'not_offered' }
}

/** The replies from the organisation on a timeline, in the order recorded. */
function responsesIn<Event extends { type: string }>(events: readonly Event[]): Event[] {
  return events.filter((event) => RESPONSES.includes(event.type))
}

/**
 * The reply that has put a complaint out of date, or `null` while the
 * complaint still agrees with the timeline.
 *
 * - A complaint written as "I have not received a response" is true only
 *   while no reply from the organisation (an acknowledgement, a request
 *   for something, a refusal) is recorded.
 * - A complaint that answers a reply ("You responded on ..., but your
 *   response does not resolve my request") names the latest reply there
 *   was when it was written. Once a later reply is recorded it names the
 *   wrong one.
 *
 * Either way the complaint may not be sent as it is: it has to be
 * discarded and written again, which then answers the latest reply. The
 * answer here is that latest reply.
 *
 * A complaint that answers a reply and was written before the replies it
 * answers were counted (`repliesAnswered`) cannot be told: it is taken to
 * be in step.
 */
export function staleComplaintReply<Event extends { type: string; occurredAt: string }>(
  complaint: Pick<RequestComplaint, 'basis' | 'repliesAnswered'>,
  events: readonly Event[]
): Event | null {
  const replies = responsesIn(events)
  const answered = complaint.basis === 'no_response' ? 0 : complaint.repliesAnswered
  if (answered === undefined || replies.length <= answered) return null
  return replies[replies.length - 1]
}

/** The complaint of a request while it can still be changed: prepared, and not yet sent. */
function draftOf(request: RequestRecord): RequestComplaint | null {
  return request.complaintSentAt === null ? (request.letter.complaint ?? null) : null
}

/**
 * Whether a complaint that has not been sent still goes where the registry
 * says, the way a draft request is checked (`checkRecipient`): `changed`
 * when the entry now gives another address by the complaint's channel,
 * `unavailable` when the broker has left the registry, is no longer
 * verified, or no longer gives that channel. `current` when there is no
 * complaint to check, or it has been sent: it went where it went.
 */
export function checkComplaintRecipient(
  request: Pick<RequestRecord, 'letter' | 'complaintSentAt'>,
  broker: BrokerEntry | null
): RecipientCheck {
  const complaint = request.complaintSentAt === null ? request.letter.complaint : undefined
  if (!complaint) return { state: 'current' }
  return checkRecipient({ channel: complaint.channel, letter: { recipient: complaint.recipient } }, broker)
}

/**
 * "Use the current details" on a complaint: puts the address the registry
 * entry gives now on a complaint that has not been sent. For the post the
 * address is also replaced at the top of the complaint, where the template
 * wrote it. Where the request itself went is a record and does not change.
 */
export async function updateComplaintRecipient(vault: ProfileVault, id: string): Promise<UpdateRecipientResult> {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  const complaint = draftOf(request)
  if (!complaint) return { ok: false, reason: 'not_draft' }

  const check = checkComplaintRecipient(request, getBroker(request.brokerSlug))
  if (check.state === 'unavailable') return { ok: false, reason: 'unavailable' }
  if (check.state === 'current') return { ok: false, reason: 'nothing_to_update' }

  const updated: RequestComplaint = { ...complaint, recipient: { ...complaint.recipient } }
  let letterUpdated = true
  if (check.what === 'email address') {
    updated.recipient.email = check.current
  } else {
    const { name } = complaint.recipient
    const from = complaint.recipient.postalAddress ?? ''
    updated.recipient.postalAddress = check.current
    const body = readdressed(complaint.body, name, from, check.current)
    if (body === null) {
      letterUpdated = false
    } else {
      updated.body = body
      updated.templateBody = readdressed(complaint.templateBody, name, from, check.current) ?? complaint.templateBody
    }
  }

  const done = await changeRequest(vault, request, { letter: { ...request.letter, complaint: updated } })
  return done ? { ok: true, letterUpdated } : { ok: false, reason: 'not_draft' }
}

export type SaveComplaintResult =
  | { ok: true; /** The request's new version, for the page's next write. */ version: string }
  | { ok: false; reason: 'not_found' | 'not_draft' | 'changed_elsewhere' }

/**
 * Replaces the subject and body of a complaint that has not been sent.
 *
 * @param version the request as the page read it (`src/lib/requests/version.ts`).
 *   When it has changed since (the complaint was saved in another tab, a
 *   reply was recorded) nothing is written.
 */
export async function saveComplaintDraft(
  vault: ProfileVault,
  id: string,
  wording: { subject: string; body: string },
  version?: string
): Promise<SaveComplaintResult> {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  const complaint = draftOf(request)
  if (!complaint) return { ok: false, reason: 'not_draft' }
  if (!sameVersion(request, version)) return { ok: false, reason: 'changed_elsewhere' }

  const saved = await writeRequest(vault, request, {
    letter: { ...request.letter, complaint: { ...complaint, ...wording } },
  })
  return saved ? { ok: true, version: saved } : { ok: false, reason: 'changed_elsewhere' }
}

/**
 * Throws away a complaint that has not been sent. The request itself is
 * untouched, and another complaint can be prepared.
 * @returns false when there is no such complaint
 */
export async function discardComplaint(vault: ProfileVault, id: string): Promise<boolean> {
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
  /** A reply has been recorded since the complaint was written, so what it says about their response is out of date. */
  | 'stale'
  /** The request changed after the page that sends this read it. */
  | 'changed_elsewhere'
  /** The registry no longer gives a checked address for the complaint's channel. */
  | 'recipient_unavailable'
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
 * that says no response came is refused once a reply has been recorded,
 * and one that answers a reply is refused once a later reply has been
 * (`staleComplaintReply`), whenever it was written and whatever wording
 * the page sends.
 *
 * Its recipient must still be one the registry gives (`checkComplaintRecipient`):
 * a complaint whose broker is no longer a checked entry, or whose entry no
 * longer gives its channel, is refused. An address that has only changed
 * is not refused here; the page shows both.
 *
 * What the complaint disclosed is recorded with it: of the details it was
 * written with, those still in the text being sent (`stillDisclosed`).
 *
 * `input.version` is the request as the page read it. When it has changed
 * since, nothing is recorded.
 *
 * The day must be on or after the first day a complaint was allowed
 * (`complaintFirstAllowed`), and on or after the latest thing already
 * recorded on the request. The same day is allowed.
 */
export async function markComplaintSent(
  vault: ProfileVault,
  id: string,
  input: { sentDate: string; subject?: string; body?: string; version?: string },
  clock: Clock
): Promise<ComplaintSentResult> {
  const found = await getRequest(vault, id)
  if (!found) return { ok: false, reason: 'not_found' }
  const complaint = draftOf(found)
  if (!complaint) return { ok: false, reason: 'not_draft' }
  if (!OPEN.includes(found.status)) return { ok: false, reason: 'not_allowed' }
  const request = await trackable(vault, found)
  if (staleComplaintReply(complaint, request.events)) return { ok: false, reason: 'stale' }
  if (!sameVersion(request, input.version)) return { ok: false, reason: 'changed_elsewhere' }
  if (checkComplaintRecipient(request, getBroker(request.brokerSlug)).state === 'unavailable') {
    return { ok: false, reason: 'recipient_unavailable' }
  }

  const problem = laterDateProblem(input.sentDate, null, clock)
  if (problem) return { ok: false, reason: problem === 'too_early' ? 'invalid_date' : problem }
  const allowed = complaintFirstAllowed(request)
  if (!allowed) return { ok: false, reason: 'not_allowed' }
  if (input.sentDate < allowed.earliest) return { ok: false, ...allowed }
  const latest = latestDate(request)
  if (latest !== null && input.sentDate < latest) return { ok: false, reason: 'before_latest', earliest: latest }
  if (input.body !== undefined && !hasVisibleText(input.body)) return { ok: false, reason: 'empty_body' }

  const subject = input.subject ?? complaint.subject
  const body = input.body ?? complaint.body
  // Of the details it was written with, those still in the text being sent.
  const written = await complaintDetails(vault, request)
  const disclosed = written ? stillDisclosed(`${subject}\n${body}`, written.details) : undefined

  const done = await changeRequest(vault, request, {
    letter: {
      ...request.letter,
      complaint: { ...complaint, subject, body, ...(disclosed ? { disclosed } : {}) },
    },
    complaintSentAt: input.sentDate,
    complaintDueAt: addDays(input.sentDate, complaint.responseDays),
    event: { type: EVENT_TYPES.complaintSent, occurredAt: input.sentDate },
  })
  // It was an unsent complaint when it was read: the row has changed in the meantime.
  return done ? { ok: true } : { ok: false, reason: 'changed_elsewhere' }
}
