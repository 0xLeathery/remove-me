/**
 * What can happen to a request after it has been sent, and when.
 *
 * The path for one request is: sent, then (when no answer comes in time,
 * or the answer is a refusal) a written complaint to the organisation,
 * then (when that is not answered in time, or is refused) a complaint to
 * the regulator. The app prepares text at each step; the person sends or
 * lodges it and records that they did.
 *
 * Everything here is worked out from the stored state, the dates and the
 * kinds of the recorded events. Nothing here is stored, and nothing here
 * reads the clock: `today` is always given.
 *
 * No server-only imports: lists and the request's page use these in the
 * browser, with the date of the person's own device. The server applies
 * the same functions before it changes anything.
 */
import { addDays, isIsoDate } from '@/lib/dates'
import type { RequestStatus } from '@/lib/db/repositories/requests'
import { isOverdue } from './due'

/** What these rules need to know about a request. */
export interface Trackable {
  status: RequestStatus
  /** When the answer to the request is due. */
  dueAt: string | null
  /** The day the complaint to the organisation was sent, and when its answer is due. */
  complaintSentAt: string | null
  complaintDueAt: string | null
  /** The kind and date of each recorded event, in the order recorded. */
  events: readonly { type: string; occurredAt: string }[]
  /**
   * For a request that is done: the day after which the app reminds the
   * person to check that broker again (`recheckDate`), worked out by the
   * page from the request's events and the rule pack. Absent or `null`
   * when there is no reminder to come.
   */
  recheckAt?: string | null
}

/**
 * What a person can record on a request that has been sent. Each is also
 * the `type` of the event it adds.
 */
export const REPLY_KINDS = [
  'acknowledged',
  'action_required',
  'action_done',
  'completed',
  'refused',
  'closed',
] as const
export type ReplyKind = (typeof REPLY_KINDS)[number]

/** Events the app adds itself, beside the replies. */
export const EVENT_TYPES = {
  created: 'created',
  sent: 'sent',
  sentDateCorrected: 'sent_date_corrected',
  complaintSent: 'complaint_sent',
  escalated: 'escalated',
  /** On a done request: the person prepared a new request to that broker from the reminder. */
  recheckPrepared: 'recheck_prepared',
  /** On a done request: the person said checking again is not needed. */
  recheckDismissed: 'recheck_dismissed',
} as const

/** States in which the request is still open with the organisation. */
const OPEN: readonly RequestStatus[] = ['sent', 'acknowledged', 'action_required', 'refused']

/**
 * Entries that are not a day something happened to the request: the moment
 * the server made the draft, and the day a sent date was corrected. The
 * `sent` entry is left out too, because it keeps the day first given when
 * the sent date is corrected; the request's own sent date stands for it.
 */
const NOT_A_DAY_IT_HAPPENED: readonly string[] = [EVENT_TYPES.created, EVENT_TYPES.sent, EVENT_TYPES.sentDateCorrected]

/**
 * The date of the latest thing on a request's timeline: the day it was
 * sent, or the latest day the person gave for anything recorded since (a
 * reply, the complaint, lodging with the regulator). `null` for a request
 * that has not been sent.
 *
 * Dates run forward: whatever the person records next must be dated on
 * this day or after it. It is the latest by date, not the last recorded,
 * so entries an earlier build let in out of order cannot lower it.
 */
export function latestDate(request: {
  sentAt: string | null
  events: readonly { type: string; occurredAt: string }[]
}): string | null {
  let latest = request.sentAt
  for (const event of request.events) {
    if (NOT_A_DAY_IT_HAPPENED.includes(event.type) || !isIsoDate(event.occurredAt)) continue
    if (latest === null || event.occurredAt > latest) latest = event.occurredAt
  }
  return latest
}

/**
 * Whether the organisation refused the complaint: a refusal recorded after
 * the complaint was sent and dated on or after the day it was sent. The
 * refusal that led to the complaint is not one, and neither is a refusal
 * dated before the complaint, in whatever order the two were recorded:
 * it cannot be an answer to a complaint that had not been sent.
 */
export function complaintRefused(request: Pick<Trackable, 'complaintSentAt' | 'events'>): boolean {
  const { complaintSentAt } = request
  if (complaintSentAt === null) return false
  const sent = request.events.map((event) => event.type).lastIndexOf(EVENT_TYPES.complaintSent)
  if (sent < 0) return false
  return request.events
    .slice(sent + 1)
    .some((event) => event.type === 'refused' && event.occurredAt >= complaintSentAt)
}

/**
 * The state a reply moves the request to, or `null` when that reply cannot
 * be recorded on the request as it stands.
 *
 * - sent → acknowledged, action required, completed, refused or closed
 * - acknowledged ⇄ action required ("I've dealt with that" goes back)
 * - acknowledged or action required → completed, refused or closed
 * - refused → closed
 * - with the regulator → completed or closed
 * - a refused request whose complaint has been sent also takes the answer
 *   to that complaint: completed, or (once) refused again
 *
 * A draft takes no reply. Nothing leaves completed or closed.
 */
export function replyTarget(kind: ReplyKind, request: Trackable): RequestStatus | null {
  const { status } = request
  const complained = request.complaintSentAt !== null

  switch (kind) {
    case 'acknowledged':
      return status === 'sent' ? 'acknowledged' : null
    case 'action_required':
      return status === 'sent' || status === 'acknowledged' ? 'action_required' : null
    case 'action_done':
      return status === 'action_required' ? 'acknowledged' : null
    case 'completed':
      if (status === 'sent' || status === 'acknowledged' || status === 'action_required') return 'completed'
      if (status === 'escalated') return 'completed'
      return status === 'refused' && complained ? 'completed' : null
    case 'refused':
      if (status === 'sent' || status === 'acknowledged' || status === 'action_required') return 'refused'
      return status === 'refused' && complained && !complaintRefused(request) ? 'refused' : null
    case 'closed':
      return OPEN.includes(status) || status === 'escalated' ? 'closed' : null
    default:
      return null
  }
}

/** The replies that can be recorded on the request as it stands, in the order a page offers them. */
export function repliesFor(request: Trackable): ReplyKind[] {
  return REPLY_KINDS.filter((kind) => replyTarget(kind, request) !== null)
}

/**
 * Whether a complaint to the organisation can be prepared: the request is
 * overdue or was refused, and no complaint has been sent for it yet.
 */
export function complaintOffered(request: Trackable, today: string): boolean {
  if (request.complaintSentAt !== null) return false
  return request.status === 'refused' || isOverdue(request, today)
}

/** Whether the complaint was sent, is still open, and its answer is late. */
export function complaintOverdue(request: Trackable, today: string): boolean {
  if (!OPEN.includes(request.status)) return false
  if (request.complaintSentAt === null || request.complaintDueAt === null) return false
  return today > request.complaintDueAt
}

/**
 * Whether the complaint for the regulator can be prepared: the complaint to
 * the organisation was sent, and either its own due date has passed or the
 * organisation refused it (a refusal recorded after the complaint and
 * dated on or after it). Not before, and not once the request is finished
 * or already with the regulator.
 *
 * Both conditions go by dates, so no order of recording opens this step
 * early. The complaint's own date is held to the first day a complaint was
 * allowed when it is recorded (`markComplaintSent`).
 */
export function regulatorReady(request: Trackable, today: string): boolean {
  if (!OPEN.includes(request.status) || request.complaintSentAt === null) return false
  return complaintOverdue(request, today) || complaintRefused(request)
}

/**
 * The day to check a broker again after it said a request was done: the
 * date of the completion (the day the person gave for "They say it is
 * done") plus `recheckDays` from the rule pack, a number that is the app's
 * own choice and not a legal period. From the day after it, the dashboard
 * reminds the person (`recheckDue`).
 *
 * Derived each time from the events; nothing is stored. `null` when there
 * is no reminder to come:
 *
 * - the request is not done, or its timeline has no dated completion;
 * - the rule pack gives no number of days;
 * - the person said it is not needed (`recheck_dismissed`), or prepared a
 *   new request from the reminder (`recheck_prepared`). Either is an event
 *   on this request, so the reminder does not return, also when the new
 *   draft is discarded later.
 */
export function recheckDate(
  request: Pick<Trackable, 'status' | 'events'>,
  recheckDays: number | null | undefined
): string | null {
  if (request.status !== 'completed' || !recheckDays || recheckDays <= 0) return null
  const answered = [EVENT_TYPES.recheckPrepared, EVENT_TYPES.recheckDismissed] as readonly string[]
  if (request.events.some((event) => answered.includes(event.type))) return null
  const done = [...request.events].reverse().find((event) => event.type === 'completed')
  return done && isIsoDate(done.occurredAt) ? addDays(done.occurredAt, recheckDays) : null
}

/** Whether the reminder to check again is due: the request is done and its day has passed. */
export function recheckDue(request: Pick<Trackable, 'status' | 'recheckAt'>, today: string): boolean {
  return request.status === 'completed' && typeof request.recheckAt === 'string' && today > request.recheckAt
}

/**
 * Why a request needs the person now, or `null` when it does not:
 *
 * - `asked`: the broker asked them for something
 * - `complain`: it is overdue, or was refused, and no complaint has been sent
 * - `regulator`: the complaint is past its due date, or was refused
 * - `draft`: it has not been sent yet
 * - `recheck`: it is done, and the day to check that broker again has passed
 *
 * A request has one reason at most, the first of these that fits.
 */
export type AttentionReason = 'asked' | 'complain' | 'regulator' | 'draft' | 'recheck'

export function attentionReason(request: Trackable, today: string): AttentionReason | null {
  if (request.status === 'draft') return 'draft'
  if (request.status === 'action_required') return 'asked'
  if (complaintOffered(request, today)) return 'complain'
  if (regulatorReady(request, today)) return 'regulator'
  if (recheckDue(request, today)) return 'recheck'
  return null
}

/** The order of the "Needs your attention" list: most urgent first. A reminder to check again is the least. */
const ATTENTION_ORDER: readonly AttentionReason[] = ['asked', 'complain', 'regulator', 'draft', 'recheck']

/** Sorts after every real date. */
const NO_DATE = '9999-12-31'

/** The date that says how long a request has needed the person: the earlier, the more urgent. */
function urgency(request: Trackable & { createdAt: string }, reason: AttentionReason): string {
  switch (reason) {
    case 'asked':
      return [...request.events].reverse().find((event) => event.type === 'action_required')?.occurredAt ?? NO_DATE
    case 'complain':
      // A refused request that is not overdue has no late date: after the overdue ones.
      return request.dueAt !== null && request.status !== 'refused' ? request.dueAt : NO_DATE
    case 'regulator':
      return request.complaintDueAt ?? NO_DATE
    case 'draft':
      return request.createdAt
    case 'recheck':
      return request.recheckAt ?? NO_DATE
  }
}

/**
 * The requests that need the person, most urgent first: those where the
 * broker asked for something, then overdue or refused requests (a
 * complaint to prepare), then complaints past their due date (the
 * regulator), then drafts not yet sent, then done requests whose broker is
 * due to be checked again. Within each, the longest-standing first.
 */
export function attentionList<T extends Trackable & { createdAt: string }>(
  requests: readonly T[],
  today: string
): { request: T; reason: AttentionReason }[] {
  return requests
    .flatMap((request) => {
      const reason = attentionReason(request, today)
      return reason ? [{ request, reason, since: urgency(request, reason) }] : []
    })
    .sort(
      (a, b) =>
        ATTENTION_ORDER.indexOf(a.reason) - ATTENTION_ORDER.indexOf(b.reason) ||
        a.since.localeCompare(b.since) ||
        a.request.createdAt.localeCompare(b.request.createdAt)
    )
    .map(({ request, reason }) => ({ request, reason }))
}

export interface StandingCounts {
  /** Prepared and not yet sent. */
  drafts: number
  /** With the broker, the organisation's complaint handler or the regulator, and not late. */
  waiting: number
  /** The attention list without the drafts and without the reminders to check a broker again. */
  needsYou: number
  /** Completed or closed. A done request with a reminder to check again is still finished. */
  finished: number
}

/** How many requests stand where. Every request is counted once. */
export function standingCounts(requests: readonly Trackable[], today: string): StandingCounts {
  const counts: StandingCounts = { drafts: 0, waiting: 0, needsYou: 0, finished: 0 }
  for (const request of requests) {
    if (request.status === 'draft') counts.drafts += 1
    else if (request.status === 'completed' || request.status === 'closed') counts.finished += 1
    else if (attentionReason(request, today) !== null) counts.needsYou += 1
    else counts.waiting += 1
  }
  return counts
}
