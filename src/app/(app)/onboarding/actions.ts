'use server'

import { revalidatePath } from 'next/cache'
import { ProfileExistsError, createProfile } from '@/lib/db/repositories/profiles'
import type { SaveResult } from '@/lib/profile/types'
import { fieldErrors, profileInputSchema } from '@/lib/validation/profile'
import { requireMarkForAction } from '@/lib/profile/guard'

/**
 * Saves everything the onboarding wizard collected as the install's
 * profile: the name, where the person lives, and every address, phone
 * number, email address and former name, in one transaction.
 *
 * @param input the wizard's entries as typed: `{ name, formerNames, place,
 *   addresses, phones, emails }`. Validated here; the browser's own check is
 *   not trusted. Nothing is logged.
 * @param mark the person mark the wizard's page was rendered with. There is
 *   no person yet, but the page must still be the session's current one.
 */
export async function createProfileAction(input: unknown, mark: unknown): Promise<SaveResult> {
  const guard = await requireMarkForAction(mark)
  if (!guard.ok) return { ok: false, error: guard.error }

  const parsed = profileInputSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Some entries need another look.', fieldErrors: fieldErrors(parsed.error) }
  }

  try {
    await createProfile(guard.vault, parsed.data)
  } catch (error) {
    if (error instanceof ProfileExistsError) {
      return { ok: false, error: 'A profile already exists. Change it on the Profile page.' }
    }
    throw error
  }

  revalidatePath('/', 'layout')
  return { ok: true }
}
