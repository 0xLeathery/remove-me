/**
 * A request's history in plain words, and the words for what a person can
 * record on it.
 *
 * No server-only imports: the request's page uses these in the browser.
 */
import { formatLongDate, isIsoDate } from '@/lib/dates'
import type { ReplyKind } from './lifecycle'

/** What each reply is called where the person chooses one. */
export const REPLY_LABELS: Record<ReplyKind, string> = {
  acknowledged: 'They acknowledged it',
  action_required: 'They asked me for something',
  action_done: 'I’ve dealt with that',
  completed: 'They say it is done',
  refused: 'They refused',
  closed: 'Close this request',
}

/** A line under each choice, saying what it means for the request. */
export const REPLY_HINTS: Record<ReplyKind, string> = {
  acknowledged: 'They have the request and have not acted on it yet.',
  action_required: 'For example proof of who you are. The request waits for you until you have dealt with it.',
  action_done: 'You gave them what they asked for. The request waits for them again.',
  completed: 'They told you they have done what the request asked. Nothing more is tracked.',
  refused: 'They will not do what the request asked, or not all of it. You can then prepare a complaint to them.',
  closed: 'You no longer need it. Nothing more is tracked, and it cannot be reopened.',
}

export interface TimelineContext {
  /** The request's channel: a web form is submitted, a letter is sent. */
  channel: string
  /** What the regulator is called for short. */
  regulator?: string
  /**
   * The reference code of the earlier request this one was prepared from
   * (a reminder to check a broker again), when there is one.
   */
  follows?: string
  /** The reference codes of the requests prepared from this one's reminder, if they still exist. */
  followedBy?: readonly string[]
}

/** What an event says happened, to the person whose request it is. */
export function eventLabel(
  event: { type: string; detail?: Record<string, string> },
  context: TimelineContext
): string {
  switch (event.type) {
    case 'created':
      return context.follows
        ? `You prepared this request, to check again after request ${context.follows}`
        : 'You prepared this request'
    case 'sent':
      return context.channel === 'web_form' ? 'You submitted their web form' : 'You sent the letter'
    case 'acknowledged':
      return 'They acknowledged it'
    case 'action_required':
      return 'They asked you for something'
    case 'action_done':
      return 'You dealt with what they asked for'
    case 'completed':
      return 'They said it is done'
    case 'refused':
      return 'They refused'
    case 'closed':
      return 'You closed this request'
    case 'sent_date_corrected': {
      const { from, to } = event.detail ?? {}
      return isIsoDate(from) && isIsoDate(to)
        ? `You corrected the sent date from ${formatLongDate(from)} to ${formatLongDate(to)}`
        : 'You corrected the sent date'
    }
    case 'complaint_sent':
      return 'You sent them your complaint'
    case 'escalated':
      return `You lodged a complaint with the ${context.regulator ?? 'regulator'}`
    case 'recheck_prepared':
      // Only a request that is still there is named. Once the new draft has
      // been discarded (or when an open draft for the same broker was used,
      // which is not linked), the entry says what was done and no more: a
      // discarded draft is not a request the person made.
      return context.followedBy?.length
        ? `You prepared a new request to check again: ${context.followedBy.join(', ')}`
        : 'You answered the reminder to check this broker again'
    case 'recheck_dismissed':
      return 'You said checking again is not needed'
    default:
      return event.type
  }
}
