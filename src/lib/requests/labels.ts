/**
 * Words for the codes stored with requests and brokers.
 *
 * Australian law gives no general right to have data erased, so nothing
 * here may describe a request as removing or erasing data.
 */
import type { RequestStatus } from '@/lib/db/repositories/requests'
import type { Channel, RequestKind } from '@/lib/registry/schema'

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
