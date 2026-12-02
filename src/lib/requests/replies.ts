/**
 * Recording what happened to a request after it was sent: the broker's
 * replies, closing it, and correcting the day it was sent.
 *
 * Which reply is allowed in which state is decided by `lifecycle.ts`; this
 * module checks the date and the note and writes the change with its event.
 * Nothing here sends anything.
 */
import 'server-only'
import { addDays, isIsoDate, oneYearBefore } from '@/lib/dates'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { changeRequest, getRequest, type RequestRecord, type RequestStatus } from '@/lib/db/repositories/requests'
import type { ProfileVault } from '@/lib/profile/scope'
import { dueDate } from './due'
import { EVENT_TYPES, REPLY_KINDS, latestDate, replyTarget, type ReplyKind, type Trackable } from './lifecycle'
import type { Clock } from './prepare'

/** The longest note a reply takes, and the longest reason a complaint takes. */
export const NOTE_MAX_LENGTH = 2000

/** A request with the kinds and dates of its events, as the lifecycle rules want it. */
export async function trackable(vault: ProfileVault, request: RequestRecord): Promise<RequestRecord & Trackable> {
  const events = await listRequestEvents(vault, request.id)
  return { ...request, events: events.map((event) => ({ type: event.type, occurredAt: event.occurredAt })) }
}

/** Free text as it is stored: Unix line ends, no white space around it. */
export function tidyText(value: string | undefined): string {
  return (value ?? '').replace(/\r\n?/g, '\n').trim()
}

export type ReplyFailure =
  | 'not_found'
  /** A draft takes no reply. */
  | 'draft'
  /** Not a reply, or not one this request takes as it stands. */
  | 'not_allowed'
  | 'invalid_date'
  | 'future_date'
  | 'before_sent'
  /** Dated before the latest thing already on the timeline; `earliest` is that day. */
  | 'before_latest'
  | 'note_too_long'

export type ReplyResult =
  | { ok: true; status: RequestStatus }
  | { ok: false; reason: Exclude<ReplyFailure, 'before_latest'> }
  | { ok: false; reason: 'before_latest'; /** The earliest day that can be given. */ earliest: string }

function isReplyKind(kind: string): kind is ReplyKind {
  return (REPLY_KINDS as readonly string[]).includes(kind)
}

/**
 * Why a date the person gives for something that happened after the
 * request was sent cannot be right, or `null`: it must be a date, at most
 * one day past the server's date (the person may be a day ahead of it),
 * and not before `earliest`.
 */
export function laterDateProblem(
  date: string,
  earliest: string | null,
  clock: Clock
): 'invalid_date' | 'future_date' | 'too_early' | null {
  if (!isIsoDate(date)) return 'invalid_date'
  if (date > addDays(clock.serverToday, 1)) return 'future_date'
  if (earliest !== null && date < earliest) return 'too_early'
  return null
}

/**
 * Records one thing that happened to a sent request, on `date`, with an
 * optional note (sealed), and moves the request to the state that follows.
 *
 * Dates run forward: `date` may not be before the request was sent, nor
 * before the latest thing already recorded on it (`latestDate`). The same
 * day is allowed.
 */
export async function recordReply(
  vault: ProfileVault,
  id: string,
  input: { kind: string; date: string; note?: string },
  clock: Clock
): Promise<ReplyResult> {
  const found = await getRequest(vault, id)
  if (!found) return { ok: false, reason: 'not_found' }
  if (!isReplyKind(input.kind)) return { ok: false, reason: 'not_allowed' }
  if (found.status === 'draft') return { ok: false, reason: 'draft' }

  const request = await trackable(vault, found)
  const status = replyTarget(input.kind, request)
  if (!status) return { ok: false, reason: 'not_allowed' }

  const problem = laterDateProblem(input.date, request.sentAt, clock)
  if (problem) return { ok: false, reason: problem === 'too_early' ? 'before_sent' : problem }
  const latest = latestDate(request)
  if (latest !== null && input.date < latest) return { ok: false, reason: 'before_latest', earliest: latest }

  const note = tidyText(input.note)
  if (note.length > NOTE_MAX_LENGTH) return { ok: false, reason: 'note_too_long' }

  const done = await changeRequest(vault, request, {
    status,
    event: { type: input.kind, occurredAt: input.date, ...(note.length > 0 ? { note } : {}) },
  })
  return done ? { ok: true, status } : { ok: false, reason: 'not_allowed' }
}

export type CorrectSentDateFailure =
  | 'not_found'
  /** Only a sent request with nothing recorded since. */
  | 'not_allowed'
  /** A complaint has been prepared, and it quotes the sent date. */
  | 'has_complaint'
  | 'invalid_date'
  | 'future_date'
  | 'too_old'
  | 'unchanged'

const BEFORE_ANY_REPLY: readonly string[] = [EVENT_TYPES.created, EVENT_TYPES.sent, EVENT_TYPES.sentDateCorrected]

/** Whether the sent date of this request can still be corrected. */
export function sentDateCorrectable(request: Trackable & { hasComplaint: boolean }): boolean {
  return (
    request.status === 'sent' &&
    !request.hasComplaint &&
    request.events.every((event) => BEFORE_ANY_REPLY.includes(event.type))
  )
}

/**
 * "Correct the sent date": for a sent request with nothing recorded since.
 * Changes the sent date and the due date and adds an event that says so,
 * dated the day it was corrected. The same rules as the sent date itself:
 * not in the future, not more than a year back.
 */
export async function correctSentDate(
  vault: ProfileVault,
  id: string,
  input: { sentDate: string },
  clock: Clock
): Promise<{ ok: true } | { ok: false; reason: CorrectSentDateFailure }> {
  if (!isIsoDate(input.sentDate)) return { ok: false, reason: 'invalid_date' }
  if (input.sentDate > addDays(clock.serverToday, 1)) return { ok: false, reason: 'future_date' }
  if (input.sentDate < oneYearBefore(clock.today)) return { ok: false, reason: 'too_old' }

  const found = await getRequest(vault, id)
  if (!found) return { ok: false, reason: 'not_found' }
  const request = await trackable(vault, found)
  if (request.letter.complaint) return { ok: false, reason: request.status === 'sent' ? 'has_complaint' : 'not_allowed' }
  if (!sentDateCorrectable({ ...request, hasComplaint: false }) || request.sentAt === null) {
    return { ok: false, reason: 'not_allowed' }
  }
  if (input.sentDate === request.sentAt) return { ok: false, reason: 'unchanged' }

  const done = await changeRequest(vault, request, {
    sentAt: input.sentDate,
    dueAt: dueDate(input.sentDate, request.letter.responseDays),
    event: {
      type: EVENT_TYPES.sentDateCorrected,
      occurredAt: clock.today,
      detail: { from: request.sentAt, to: input.sentDate },
    },
  })
  return done ? { ok: true } : { ok: false, reason: 'not_allowed' }
}
