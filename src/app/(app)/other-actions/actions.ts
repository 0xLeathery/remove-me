'use server'

import { revalidatePath } from 'next/cache'
import { clientToday, todayIso } from '@/lib/dates'
import { getFirstProfile } from '@/lib/db/repositories/profiles'
import { clearActionDone, markActionDone, type MarkDoneFailure } from '@/lib/one-off-actions'
import { DEVICE_DATE_MESSAGE } from '@/lib/requests/messages'
import { requireUnlockedForAction } from '@/lib/vault'

export interface OneOffState {
  saved?: boolean
  error?: string
}

const MESSAGES: Record<MarkDoneFailure | 'no_profile', string> = {
  no_profile: 'Save your profile first.',
  unknown_action: 'That action is not one this app lists for where you live.',
  invalid_date: 'Enter the date you did it.',
  future_date: 'The date cannot be in the future.',
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.slice(0, 100) : ''
}

/**
 * Notes the day the person did a one-off action (stored encrypted). The
 * app does nothing on the action's own site.
 *
 * Form fields: `action` (its ID in the rule pack), `date`, and `today`,
 * the browser's own date.
 */
export async function markOneOffDoneAction(_previous: OneOffState, formData: FormData): Promise<OneOffState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const profile = await getFirstProfile(guard.vault)
  if (!profile) return { error: MESSAGES.no_profile }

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
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const profile = await getFirstProfile(guard.vault)
  if (!profile) return { error: MESSAGES.no_profile }

  const result = await clearActionDone(guard.vault, profile, text(formData.get('action')))
  if (!result.ok) return { error: MESSAGES[result.reason] }

  revalidatePath('/other-actions')
  return { saved: true }
}
