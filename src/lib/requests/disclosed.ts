/**
 * What a stored request discloses.
 *
 * - `disclosedDetails` reads it back from the identifier IDs the request
 *   recorded, with the values the profile has now. For a draft: to show
 *   the person what they chose, and to put their details beside the fields
 *   of a broker's web form.
 * - `disclosedRecord` is what a page shows. For a request that has been
 *   sent it is the snapshot sealed with it that day (`letter.disclosed`),
 *   which later changes to the profile do not touch.
 */
import 'server-only'
import { getIdentifiersByIds, type Identifier } from '@/lib/db/repositories/identifiers'
import { getProfileById, type Profile } from '@/lib/db/repositories/profiles'
import type { DisclosedDetail, RequestRecord } from '@/lib/db/repositories/requests'
import { formatPhone, formatPhoneFor } from '@/lib/profile/phone'
import type { FormFieldValue } from '@/lib/registry'
import type { UnlockedVault } from '@/lib/vault'
import { requestName } from './name'

export type { DisclosedDetail }

export interface Disclosed {
  profile: Profile | null
  /** The recorded identifiers still on the profile, in the order recorded. */
  identifiers: Identifier[]
  /** The name, then each identifier, labelled for reading. */
  list: DisclosedDetail[]
  /** How many recorded identifiers have since been taken off the profile. */
  missing: number
}

export async function disclosedDetails(
  vault: UnlockedVault,
  request: Pick<RequestRecord, 'profileId' | 'letter'>
): Promise<Disclosed> {
  const profile = await getProfileById(vault, request.profileId)
  const ids = request.letter.identifierIds
  const identifiers = await getIdentifiersByIds(vault, request.profileId, ids)

  // The first recorded ID is the contact mailbox the request was prepared with.
  const contactId = ids[0]
  const list: DisclosedDetail[] = profile ? [{ label: 'Name', value: requestName(profile) }] : []
  for (const identifier of identifiers) {
    if (identifier.kind === 'email') {
      list.push({ label: identifier.id === contactId ? 'Email' : 'Other email', value: identifier.value })
    } else if (identifier.kind === 'phone') {
      list.push({ label: 'Phone', value: formatPhone(identifier.value) })
    } else if (identifier.kind === 'address') {
      list.push({ label: 'Address', value: identifier.value })
    } else {
      list.push({ label: 'Former name', value: identifier.value })
    }
  }

  return { profile, identifiers, list, missing: ids.length - identifiers.length }
}

/**
 * For each kind of web-form field, the disclosed details that go into it.
 * A phone number is written the local way when it is a number of `country`
 * (the form's own country), since that is what such a form expects.
 */
export function formFieldValues(disclosed: Disclosed, country: string): Record<FormFieldValue, string[]> {
  const { profile, identifiers } = disclosed
  const emails = identifiers.filter((identifier) => identifier.kind === 'email')
  return {
    first_name: profile ? [profile.firstName] : [],
    last_name: profile ? [profile.lastName] : [],
    full_name: profile ? [requestName(profile)] : [],
    // Only the contact email: a form's one email field is where the broker answers.
    email: emails.slice(0, 1).map((identifier) => identifier.value),
    phone: identifiers
      .filter((identifier) => identifier.kind === 'phone')
      .map((identifier) => formatPhoneFor(identifier.value, country)),
    address: identifiers.filter((identifier) => identifier.kind === 'address').map((identifier) => identifier.value),
    none: [],
  }
}

export interface DisclosedRecord {
  /** The name, then each detail, labelled for reading. */
  list: DisclosedDetail[]
  /**
   * True when `list` is what the request said on the day it was sent.
   * False when it is the profile as it is now: a draft, or a request sent
   * before snapshots were kept.
   */
  asSent: boolean
  /** With `asSent` false: how many chosen details have since been taken off the profile. */
  missing: number
}

/** What a request's page says the request discloses (or disclosed). */
export async function disclosedRecord(
  vault: UnlockedVault,
  request: Pick<RequestRecord, 'profileId' | 'letter'>
): Promise<DisclosedRecord> {
  if (request.letter.disclosed) return { list: request.letter.disclosed, asSent: true, missing: 0 }
  const now = await disclosedDetails(vault, request)
  return { list: now.list, asSent: false, missing: now.missing }
}
