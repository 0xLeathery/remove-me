'use server'

import { redirect } from 'next/navigation'
import { clientToday, todayIso } from '@/lib/dates'
import { DEVICE_DATE_MESSAGE } from '@/lib/requests/messages'
import { CORRECTION_MAX_LENGTH } from '@/lib/requests/limits'
import { prepareRequest, type PrepareFailure } from '@/lib/requests/prepare'
import { requireProfileForAction } from '@/lib/profile/guard'

export interface PrepareState {
  error?: string
}

const MESSAGES: Record<PrepareFailure, string> = {
  no_profile: 'Save your profile first: a request needs your name and contact email.',
  unknown_broker: 'That broker is not in the registry.',
  unverified:
    'The contact details of this entry have not been checked against the company’s own site, so nothing can be prepared for it.',
  not_covered: 'There is no request yet for where your profile says you live and this broker.',
  kind_not_offered: 'This broker does not take that kind of request.',
  channel_required: 'Choose how the request will go to the broker.',
  channel_not_offered: 'This request cannot be sent that way to this broker.',
  correction_required: 'Say what is wrong and what it should say.',
  correction_too_long: `Keep what is wrong to ${CORRECTION_MAX_LENGTH.toLocaleString('en-AU')} characters.`,
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Prepares one request (or reopens the open draft for the same broker and
 * kind) and opens it. Nothing is sent.
 *
 * Form fields: `slug`, `kind`, `channel` (when there is a choice), one
 * `identifier` per ticked detail (an identifier ID), `correction` (for a
 * correction), and `today`, the browser's own date.
 *
 * The request is the active person's. An identifier ID that is not one of
 * theirs (another person's of the same vault included) is ignored.
 */
export async function prepareRequestAction(_previous: PrepareState, formData: FormData): Promise<PrepareState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.reason === 'no_profile' ? MESSAGES.no_profile : guard.error }

  const slug = text(formData.get('slug'))
  if (slug.length === 0 || slug.length > 100) return { error: MESSAGES.unknown_broker }

  const today = clientToday(formData.get('today'), todayIso())
  if (!today) return { error: DEVICE_DATE_MESSAGE }

  const identifierIds = formData
    .getAll('identifier')
    .filter((value): value is string => typeof value === 'string' && value.length <= 100)
    .slice(0, 50)

  const result = await prepareRequest(guard.vault, {
    brokerSlug: slug,
    kind: text(formData.get('kind')),
    channel: text(formData.get('channel')),
    identifierIds,
    correction: text(formData.get('correction')),
    today,
  })
  if (!result.ok) return { error: MESSAGES[result.reason] }

  redirect(`/requests/${result.id}`)
}
