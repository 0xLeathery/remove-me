/**
 * Words for the codes stored with requests and brokers.
 *
 * Australian law gives no general right to have data erased, so nothing
 * here may describe a request as removing or erasing data.
 */
import type { RequestStatus } from '@/lib/db/repositories/requests'
import type { Channel, IdentifierNeed, RequestKind } from '@/lib/registry/schema'

export const KIND_LABELS: Record<RequestKind, string> = {
  stop_marketing: 'Stop direct marketing',
  source: 'Name the source of your information',
  access: 'Give access to your information',
  correction: 'Correct your information',
}

export const STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  acknowledged: 'Acknowledged',
  action_required: 'Action required',
  completed: 'Completed',
  refused: 'Refused',
  closed: 'Closed',
  escalated: 'Escalated',
}

export const CHANNEL_LABELS: Record<Channel['type'], string> = {
  post: 'Post',
  email: 'Email',
  web_form: 'Web form',
}

export function kindLabel(kind: string): string {
  return Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind as RequestKind] : kind
}

export function channelLabel(channel: string): string {
  return Object.hasOwn(CHANNEL_LABELS, channel) ? CHANNEL_LABELS[channel as Channel['type']] : channel
}

/** The kinds the app prepares, in words for someone choosing one. */
export const KIND_CHOICES: Record<'stop_marketing' | 'access' | 'correction', { title: string; detail: string }> = {
  stop_marketing: {
    title: 'Stop direct marketing and name the source',
    detail:
      'Asks the broker to stop marketing to you, to stop using or passing on your details for other organisations’ marketing, and to tell you where it got them.',
  },
  access: {
    title: 'Give access to your information',
    detail: 'Asks the broker for a copy of the personal information it holds about you.',
  },
  correction: {
    title: 'Correct your information',
    detail:
      'Asks the broker to correct information about you that is inaccurate, out of date, incomplete, irrelevant or misleading.',
  },
}

/**
 * What each kind of request asks for, in the words a person would use on a
 * broker's own web form, which words its options its own way: "This
 * request is for: access to my information".
 */
export const KIND_ASKS: Record<'stop_marketing' | 'access' | 'correction', string> = {
  stop_marketing: 'stop using my details for marketing',
  access: 'access to my information',
  correction: 'a correction',
}

/** `KIND_ASKS` for a stored kind, or `null` for a kind the app has no such words for. */
export function kindAsks(kind: string): string | null {
  return Object.hasOwn(KIND_ASKS, kind) ? KIND_ASKS[kind as keyof typeof KIND_ASKS] : null
}

/** A channel as a choice of how a request will go. */
export const CHANNEL_CHOICES: Record<Channel['type'], string> = {
  email: 'By email, from your own mailbox',
  post: 'By post',
  web_form: 'Through the broker’s own web form',
}

export const IDENTIFIER_NEED_LABELS: Record<IdentifierNeed, string> = {
  name: 'name',
  email: 'email address',
  phone: 'phone number',
  address: 'address',
  date_of_birth: 'date of birth',
}

export const CATEGORY_LABELS: Record<string, string> = {
  people_search: 'People search',
  marketing: 'Marketing data',
  financial: 'Financial data',
  recruitment: 'Recruitment',
  risk_mitigation: 'Risk and identity checks',
  business_contacts: 'Business contact data',
  property: 'Property data',
}

export function categoryLabel(category: string): string {
  return Object.hasOwn(CATEGORY_LABELS, category) ? CATEGORY_LABELS[category] : category
}

/** `a phone number`, `an address`. For the lower-case English nouns used on these pages. */
export function withArticle(thing: string): string {
  return `${/^[aeiou]/i.test(thing) ? 'an' : 'a'} ${thing}`
}

/** `a`, `a and b`, `a, b and c`. */
export function listInWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
