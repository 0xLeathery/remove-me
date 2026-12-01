'use server'

import { revalidatePath } from 'next/cache'
import { saveMinimalProfile } from '@/lib/db/repositories/profiles'
import { minimalProfileSchema } from '@/lib/validation/minimal-profile'
import { requireUnlockedForAction } from '@/lib/vault'

export type ProfileField = 'firstName' | 'lastName' | 'email' | 'country' | 'region'

export interface ProfileState {
  saved?: boolean
  error?: string
  fieldErrors?: Partial<Record<ProfileField, string>>
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}

/** Saves the name, contact email and jurisdiction into the vault. */
export async function saveProfileAction(_previous: ProfileState, formData: FormData): Promise<ProfileState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const parsed = minimalProfileSchema.safeParse({
    firstName: field(formData, 'firstName'),
    lastName: field(formData, 'lastName'),
    email: field(formData, 'email'),
    country: field(formData, 'country'),
    region: field(formData, 'region'),
  })
  if (!parsed.success) {
    const fieldErrors: Partial<Record<ProfileField, string>> = {}
    for (const issue of parsed.error.issues) {
      const name = issue.path[0] as ProfileField | undefined
      if (name && !fieldErrors[name]) fieldErrors[name] = issue.message
    }
    return { error: 'Check the marked fields.', fieldErrors }
  }

  await saveMinimalProfile(guard.vault, parsed.data)
  revalidatePath('/profile')
  return { saved: true }
}
