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
import { getContactMailbox, getIdentifiersByIds, type Identifier } from '@/lib/db/repositories/identifiers'
import { getProfileById, type Profile } from '@/lib/db/repositories/profiles'
import type { DisclosedDetail, RequestRecord } from '@/lib/db/repositories/requests'
import { formatPhone } from '@/lib/profile/phone'
import type { FormFieldValue } from '@/lib/registry'
import type { UnlockedVault } from '@/lib/vault'
import { requestName } from './name'

export type { DisclosedDetail }

export interface Disclosed {
  profile: Profile | null
  /** The recorded identifiers still on the profile, in the order recorded. */
  identifiers: Identifier[]
  /**
   * The contact email the request gives: the mailbox it was prepared with,
   * or, when that has since been taken off the profile, the profile's
   * contact mailbox as it is now. Never one of the other emails. `null`
   * only when the profile has no contact mailbox at all.
   */
  contactEmail: string | null
  /** The name, the contact email, then each other identifier, labelled for reading. */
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

  // The first recorded ID is the contact mailbox the request was prepared
  // with. Every request gives a contact email: if that mailbox has gone,
  // it is the one the profile has now.
  const recorded = identifiers.find((identifier) => identifier.id === ids[0] && identifier.kind === 'email')
  const contact = recorded ?? (await getContactMailbox(vault, request.profileId))

  const list: DisclosedDetail[] = profile ? [{ label: 'Name', value: requestName(profile) }] : []
  if (contact && !identifiers.some((identifier) => identifier.id === contact.id)) {
    list.push({ label: 'Email', value: contact.value })
  }
  for (const identifier of identifiers) {
    if (identifier.kind === 'email') {
      list.push({ label: identifier.id === contact?.id ? 'Email' : 'Other email', value: identifier.value })
    } else if (identifier.kind === 'phone') {
      list.push({ label: 'Phone', value: formatPhone(identifier.value) })
    } else if (identifier.kind === 'address') {
      list.push({ label: 'Address', value: identifier.value })
    } else {
      list.push({ label: 'Former name', value: identifier.value })
    }
  }

  return { profile, identifiers, contactEmail: contact?.value ?? null, list, missing: ids.length - identifiers.length }
}

/**
 * For each kind of web-form field, the disclosed details that go into it.
 *
 * - The Email field always gets the contact email: a form's one email
 *   field is where the broker answers.
 * - A phone number is written in international form (`+61 491 570 156`),
 *   as letters write it: a broker's form may be run from another country,
 *   where a number written the local way would be read as one of theirs.
 */
export function formFieldValues(disclosed: Disclosed): Record<FormFieldValue, string[]> {
  const { profile, identifiers, contactEmail } = disclosed
  return {
    first_name: profile ? [profile.firstName] : [],
    last_name: profile ? [profile.lastName] : [],
    full_name: profile ? [requestName(profile)] : [],
    email: contactEmail ? [contactEmail] : [],
    phone: identifiers
      .filter((identifier) => identifier.kind === 'phone')
      .map((identifier) => formatPhone(identifier.value)),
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
