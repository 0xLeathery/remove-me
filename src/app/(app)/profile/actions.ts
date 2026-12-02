'use server'

import { revalidatePath } from 'next/cache'
import type { z } from 'zod'
import {
  replaceAddresses,
  replaceEmails,
  replaceFormerNames,
  replacePhones,
} from '@/lib/db/repositories/identifiers'
import {
  updateProfileJurisdiction,
  updateProfileName,
  type Profile,
} from '@/lib/db/repositories/profiles'
import { DEFAULT_COUNTRY, splitJurisdiction } from '@/lib/jurisdictions'
import type { SaveResult } from '@/lib/profile/types'
import {
  addressesSchema,
  emailsSchema,
  fieldErrors,
  formerNamesSchema,
  jurisdictionSchema,
  nameSchema,
  phonesSchema,
} from '@/lib/validation/profile'
import { requireProfileForAction } from '@/lib/profile/guard'
import type { UnlockedVault } from '@/lib/vault'

const INVALID = 'Some entries need another look.'

/**
 * The frame every action below shares: check the session, find the active
 * profile (the person the session works on; no action takes a profile ID),
 * validate what was sent (never trusting the browser's own check), store
 * it, and have the profile page read it afresh.
 *
 * Each action takes the section's values exactly as its card's form holds
 * them and replaces that section only, and the person mark the profile
 * page was rendered with (`mark`): a card that was opened for one person
 * saves nothing once the session works on another. Nothing is logged.
 */
async function saveSection<Schema extends z.ZodType>(
  schemaFor: (profile: Profile) => Schema,
  input: unknown,
  mark: unknown,
  store: (vault: UnlockedVault, profile: Profile, values: z.output<Schema>) => Promise<void> | void
): Promise<SaveResult> {
  const guard = await requireProfileForAction(mark)
  if (!guard.ok) {
    return { ok: false, error: guard.reason === 'no_profile' ? 'Set up your profile first.' : guard.error }
  }
  const { profile } = guard

  const parsed = schemaFor(profile).safeParse(input)
  if (!parsed.success) return { ok: false, error: INVALID, fieldErrors: fieldErrors(parsed.error) }

  await store(guard.vault, profile, parsed.data)
  revalidatePath('/profile')
  return { ok: true }
}

/** Saves the first, middle and last name. */
export async function saveNameAction(input: unknown, mark: unknown): Promise<SaveResult> {
  const saved = await saveSection(
    () => nameSchema,
    input,
    mark,
    async (vault, profile, name) => {
      await updateProfileName(vault, profile.id, name)
    }
  )
  // The header shows the first name, and a layout is not rendered again by itself.
  if (saved.ok) revalidatePath('/', 'layout')
  return saved
}

/** Saves the country and state or territory the person lives in. */
export async function saveJurisdictionAction(input: unknown, mark: unknown): Promise<SaveResult> {
  return saveSection(
    () => jurisdictionSchema,
    input,
    mark,
    (_vault, profile, place) => {
      updateProfileJurisdiction(profile.id, place.jurisdiction)
    }
  )
}

/** Saves the list of addresses (at most five; none is allowed). */
export async function saveAddressesAction(input: unknown, mark: unknown): Promise<SaveResult> {
  return saveSection(
    () => addressesSchema,
    input,
    mark,
    async (vault, profile, addresses) => {
      await replaceAddresses(vault, profile.id, addresses)
    }
  )
}

/**
 * Saves the list of phone numbers (at most three; none is allowed). A
 * number written without a country code is read as one of the profile's
 * country, and every number is stored in E.164.
 */
export async function savePhonesAction(input: unknown, mark: unknown): Promise<SaveResult> {
  return saveSection(
    (profile) => phonesSchema(splitJurisdiction(profile.jurisdiction)?.country ?? DEFAULT_COUNTRY),
    input,
    mark,
    async (vault, profile, phones) => {
      await replacePhones(vault, profile.id, phones)
    }
  )
}

/** Saves the list of email addresses (one to three), one of them the contact mailbox. */
export async function saveEmailsAction(input: unknown, mark: unknown): Promise<SaveResult> {
  return saveSection(
    () => emailsSchema,
    input,
    mark,
    async (vault, profile, emails) => {
      await replaceEmails(vault, profile.id, emails)
    }
  )
}

/** Saves the list of former names (at most five; none is allowed). */
export async function saveFormerNamesAction(input: unknown, mark: unknown): Promise<SaveResult> {
  return saveSection(
    () => formerNamesSchema,
    input,
    mark,
    async (vault, profile, names) => {
      await replaceFormerNames(vault, profile.id, names)
    }
  )
}
