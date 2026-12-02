'use server'

import { revalidatePath } from 'next/cache'
import { clientToday, todayIso } from '@/lib/dates'
import { clearActionDone, markActionDone, type MarkDoneFailure } from '@/lib/one-off-actions'
import { DEVICE_DATE_MESSAGE } from '@/lib/requests/messages'
import { requireProfileForAction } from '@/lib/profile/guard'

export interface OneOffState {
  saved?: boolean
  error?: string
}

const MESSAGES: Record<MarkDoneFailure | 'no_profile', string> = {
  no_profile: 'Save your profile first.',
  unknown_action: 'That action is not one this app lists for where you live.',
  invalid_date: 'Enter the date you did it.',
  future_date: 'The date cannot be in the future.',
  person_gone: 'This person is no longer in the vault, so nothing was recorded. Reload the page.',
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.slice(0, 100) : ''
}

/**
 * Notes the day the active person did a one-off action (stored encrypted,
 * in a row of their own). The app does nothing on the action's own site.
 *
 * Form fields: `action` (its ID in the rule pack), `date`, and `today`,
 * the browser's own date.
 */
export async function markOneOffDoneAction(_previous: OneOffState, formData: FormData): Promise<OneOffState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.reason === 'no_profile' ? MESSAGES.no_profile : guard.error }
  const { profile } = guard

  const serverToday = todayIso()
  if (!clientToday(formData.get('today'), serverToday)) return { error: DEVICE_DATE_MESSAGE }

  const result = await markActionDone(guard.vault, profile, text(formData.get('action')), text(formData.get('date')), serverToday)
  if (!result.ok) return { error: MESSAGES[result.reason] }

  revalidatePath('/other-actions')
  return { saved: true }
}

/**
 * Takes the "done" mark off a one-off action again.
 *
 * Form fields: `action`.
 */
export async function clearOneOffDoneAction(_previous: OneOffState, formData: FormData): Promise<OneOffState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.reason === 'no_profile' ? MESSAGES.no_profile : guard.error }
  const { profile } = guard

  const result = await clearActionDone(guard.vault, profile, text(formData.get('action')))
  if (!result.ok) return { error: MESSAGES[result.reason] }

  revalidatePath('/other-actions')
  return { saved: true }
}
