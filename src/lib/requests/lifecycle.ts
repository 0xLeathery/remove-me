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
} as const

/** States in which the request is still open with the organisation. */
const OPEN: readonly RequestStatus[] = ['sent', 'acknowledged', 'action_required', 'refused']

/**
 * Whether the organisation refused the complaint: a refusal recorded after
 * the complaint was sent. The refusal that led to the complaint is not one.
 */
export function complaintRefused(request: Pick<Trackable, 'complaintSentAt' | 'events'>): boolean {
  if (request.complaintSentAt === null) return false
  const sent = request.events.map((event) => event.type).lastIndexOf(EVENT_TYPES.complaintSent)
  if (sent < 0) return false
  return request.events.slice(sent + 1).some((event) => event.type === 'refused')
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
 * the organisation was sent, and either its due date has passed or the
 * organisation refused it. Not before, and not once the request is
 * finished or already with the regulator.
 */
export function regulatorReady(request: Trackable, today: string): boolean {
  if (!OPEN.includes(request.status) || request.complaintSentAt === null) return false
  return complaintOverdue(request, today) || complaintRefused(request)
}
