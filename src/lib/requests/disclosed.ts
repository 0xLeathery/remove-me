/**
 * What a stored request discloses.
 *
 * The record is the list sealed with the request (`letter.disclosed`),
 * which later changes to the profile do not touch. When it is sealed
 * depends on how the request goes:
 *
 * - A letter (email or post): when the letter is written, from the very
 *   values the template was given (`letterDisclosure`). Recording the
 *   letter as sent keeps that list; the profile is not read again. So the
 *   record always says what the letter carried, even when the profile was
 *   edited between writing the letter and sending it.
 * - A web form: when the person records the form as submitted, from the
 *   profile as it is then (`disclosedDetails`), because that is when they
 *   copy the values across. It is recorded only when that list is the one
 *   the guided page showed them (`detailsStamp`): after an edit to the
 *   profile in between, the page must be loaded again first.
 *
 * - `disclosedDetails` reads the chosen identifiers back with the values
 *   the profile has now: for a web-form draft, to put the person's details
 *   beside the form's fields.
 * - `webFormDisclosure` is that plus what the form's own recorded fields
 *   add (a required middle name, the country): what a web-form request
 *   discloses, shown on its draft and sealed when it is submitted.
 * - `checkLetterDetails` tells a draft letter whose details the profile no
 *   longer gives, so the page can say so and offer to write it again.
 * - `disclosedRecord` is what a page shows.
 * - `detailsStamp` marks a list as a page showed it, so that "I've
 *   submitted it" records exactly the list its page showed, or nothing.
 */
import 'server-only'
import { createHmac, randomBytes } from 'node:crypto'
import {
  getContactMailbox,
  getIdentifiersByIds,
  listProfileDetails,
  type EmailIdentifier,
  type Identifier,
} from '@/lib/db/repositories/identifiers'
import { countryName } from '@/lib/countries'
import { getProfileById, type Profile } from '@/lib/db/repositories/profiles'
import type { DisclosedDetail, RequestRecord } from '@/lib/db/repositories/requests'
import { splitJurisdiction } from '@/lib/jurisdictions'
import { formatPhone } from '@/lib/profile/phone'
import { getBroker, webFormChannel, type FormField, type FormFieldValue } from '@/lib/registry'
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
 * - A chosen address is given whole (`address`) and in the pieces some
 *   forms ask for one by one. With several addresses chosen, each piece
 *   lists one value for each address that has it, in the same order.
 * - `country` is the name of the country the person lives in (the
 *   profile's own, which is also the law the request is made under).
 * - `middle_name` is the profile's, when it has one. Whether it is shown
 *   is the page's decision (`formExtras`): only where the form requires it.
 */
export function formFieldValues(disclosed: Disclosed): Record<FormFieldValue, string[]> {
  const { profile, identifiers, contactEmail } = disclosed
  const addresses = identifiers.filter((identifier) => identifier.kind === 'address')
  const part = (pick: (address: (typeof addresses)[number]['address']) => string | undefined): string[] =>
    addresses.map((identifier) => pick(identifier.address)?.trim() ?? '').filter((value) => value.length > 0)
  const country = profile ? splitJurisdiction(profile.jurisdiction)?.country : undefined

  return {
    first_name: profile ? [profile.firstName] : [],
    middle_name: profile?.middleName ? [profile.middleName] : [],
    last_name: profile ? [profile.lastName] : [],
    full_name: profile ? [requestName(profile)] : [],
    email: contactEmail ? [contactEmail] : [],
    phone: identifiers
      .filter((identifier) => identifier.kind === 'phone')
      .map((identifier) => formatPhone(identifier.value)),
    address: addresses.map((identifier) => identifier.value),
    address_line1: part((address) => address.line1),
    address_line2: part((address) => address.line2),
    locality: part((address) => address.locality),
    region: part((address) => address.region),
    postcode: part((address) => address.postcode),
    country: country ? [countryName(country)] : [],
    none: [],
  }
}

/**
 * What a form's own fields add to what a request discloses, beyond what
 * was chosen for it:
 *
 * - `Middle name`: only when a field of the form asks for one **and
 *   requires it**, and the profile has one. A middle name is in no letter
 *   and no other request, so a form that merely offers a box for it does
 *   not get it.
 * - `Country`: when a field of the form asks for the country.
 *
 * Nothing for a form whose fields have not been recorded.
 */
export function formExtras(
  disclosed: Pick<Disclosed, 'profile'>,
  fields: readonly FormField[] | undefined
): { middleName: string | null; country: string | null } {
  const { profile } = disclosed
  const asks = (value: FormFieldValue, mustBeRequired = false) =>
    (fields ?? []).some((field) => field.value === value && (!mustBeRequired || field.required))
  const country = profile ? splitJurisdiction(profile.jurisdiction)?.country : undefined
  return {
    middleName: asks('middle_name', true) && profile?.middleName ? profile.middleName : null,
    country: asks('country') && country ? countryName(country) : null,
  }
}

/**
 * What a web-form request discloses, with the values the profile has now:
 * the details chosen for it (`disclosedDetails`) and what the fields of
 * the form for this kind of request add (`formExtras`), as the registry
 * records that form today. This is the list a draft's page shows, and the
 * list sealed with the request when the form is recorded as submitted.
 *
 * The form is the one for the request's kind (`webFormChannel`): an entry
 * may have a form for each kind, with other fields.
 */
export async function webFormDisclosure(
  vault: UnlockedVault,
  request: Pick<RequestRecord, 'profileId' | 'letter' | 'brokerSlug' | 'kind'>
): Promise<Disclosed> {
  const disclosed = await disclosedDetails(vault, request)
  const broker = getBroker(request.brokerSlug)
  const form = broker ? webFormChannel(broker, request.kind) : null
  const extras = formExtras(disclosed, form?.form_fields)

  const list = [...disclosed.list]
  if (extras.middleName) {
    const afterName = list.findIndex((detail) => detail.label === 'Name') + 1
    list.splice(afterName, 0, { label: 'Middle name', value: extras.middleName })
  }
  if (extras.country) list.push({ label: 'Country', value: extras.country })
  return { ...disclosed, list }
}

const STAMP_KEY = Symbol.for('remove-me.details-stamp-key')

/** A key made when the server first needs one and kept in its memory only: a restart makes another. */
function stampKey(): Buffer {
  const store = globalThis as { [STAMP_KEY]?: Buffer }
  return (store[STAMP_KEY] ??= randomBytes(32))
}

/**
 * A stamp of a list of details exactly as it stands: the same list gives
 * the same stamp, and any other list another.
 *
 * The guided web-form page is rendered with the stamp of the list it
 * shows, and sends it back with "I've submitted it" (`DETAILS_FIELD`). The
 * server makes the list again and records it only when its stamp is the
 * one the page sent: the record is then what the page showed, and so what
 * the person copied into the broker's form. When the profile was edited
 * in between, the stamps differ and nothing is recorded.
 *
 * It is a keyed digest, with a key that exists only in this server's
 * memory. Nothing about the details can be worked out from it, or checked
 * against it, anywhere else; after a restart every earlier stamp is simply
 * out of date, and the page is loaded again. It is sent in a form field
 * and compared; it is never stored, logged or put in an address.
 */
export function detailsStamp(list: readonly DisclosedDetail[]): string {
  const text = JSON.stringify(list.map((detail) => [detail.label, detail.value]))
  return createHmac('sha256', stampKey()).update(text, 'utf8').digest('base64url')
}

/** What a letter gives the broker: the list the template is given, and the two values it also uses in its text. */
export interface LetterDisclosure {
  /**
   * In the order letters list them: the name, chosen former names, the
   * contact email, chosen other emails, phone numbers and addresses.
   */
  identifiers: DisclosedDetail[]
  /** The contact mailbox's ID, then the ID of each other identifier listed. */
  identifierIds: string[]
  fullName: string
  contactEmail: string
}

/**
 * The details a letter discloses, from the profile as it is now: the name
 * and the contact mailbox, which every request gives, and those of
 * `chosenIds` that are on the profile. IDs that are not the profile's are
 * ignored.
 */
export async function letterDisclosure(
  vault: UnlockedVault,
  profile: Profile,
  mailbox: EmailIdentifier,
  chosenIds: readonly string[]
): Promise<LetterDisclosure> {
  const chosen = new Set(chosenIds)
  const details = await listProfileDetails(vault, profile.id)
  const picked = <T extends { id: string }>(items: T[]): T[] =>
    items.filter((item) => chosen.has(item.id) && item.id !== mailbox.id)

  const formerNames = picked(details.formerNames)
  const otherEmails = picked(details.emails)
  const phones = picked(details.phones)
  const addresses = picked(details.addresses)
  const fullName = requestName(profile)

  return {
    identifiers: [
      { label: 'Name', value: fullName },
      ...formerNames.map((item) => ({ label: 'Former name', value: item.value })),
      { label: 'Email', value: mailbox.value },
      ...otherEmails.map((item) => ({ label: 'Other email', value: item.value })),
      ...phones.map((item) => ({ label: 'Phone', value: formatPhone(item.value) })),
      // With the first line, the place and the postcode as the profile holds them apart:
      // the record of what a sent letter carried is judged by them (`as-sent.ts`).
      ...addresses.map((item) => ({
        label: 'Address',
        value: item.value,
        address: {
          line1: item.address.line1,
          locality: item.address.locality,
          ...(item.address.postcode ? { postcode: item.address.postcode } : {}),
        },
      })),
    ],
    identifierIds: [mailbox.id, ...[...formerNames, ...otherEmails, ...phones, ...addresses].map((item) => item.id)],
    fullName,
    contactEmail: mailbox.value,
  }
}

/**
 * What a request's letter would disclose if it were written now: the
 * details chosen for it, with the values the profile has today. A chosen
 * detail that has been taken off the profile is left out. The contact
 * email is the mailbox the request was prepared with, or, when that has
 * gone, the profile's contact mailbox now (as `disclosedDetails` has it).
 * `null` when the profile, or any contact mailbox, is gone.
 */
export async function currentLetterDisclosure(
  vault: UnlockedVault,
  request: Pick<RequestRecord, 'profileId' | 'letter'>
): Promise<LetterDisclosure | null> {
  const profile = await getProfileById(vault, request.profileId)
  if (!profile) return null

  const ids = request.letter.identifierIds
  const [recorded] = ids.length > 0 ? await getIdentifiersByIds(vault, request.profileId, [ids[0]]) : []
  const mailbox = recorded?.kind === 'email' ? recorded : await getContactMailbox(vault, request.profileId)
  return mailbox ? letterDisclosure(vault, profile, mailbox, ids) : null
}

function sameDetails(a: readonly DisclosedDetail[], b: readonly DisclosedDetail[]): boolean {
  return a.length === b.length && a.every((detail, index) => detail.label === b[index].label && detail.value === b[index].value)
}

export type DetailsCheck =
  | { state: 'current' }
  | {
      /**
       * The profile no longer gives what the letter carries: a chosen
       * detail (or the name, or the contact email) was changed or taken off
       * the profile after the letter was written.
       */
      state: 'changed'
      /** What the letter carries: the list sealed with it. */
      inLetter: DisclosedDetail[]
      /** What it would carry if written now. `null` when the profile or its contact mailbox is gone. */
      now: DisclosedDetail[] | null
    }

/**
 * Whether a draft letter still carries the details the profile gives.
 *
 * Only a draft letter with its list sealed is compared. A web form has no
 * letter (its values are read when it is submitted), a sent letter went as
 * it went, and a draft written before lists were sealed with letters has
 * nothing to compare with.
 */
export async function checkLetterDetails(
  vault: UnlockedVault,
  request: Pick<RequestRecord, 'profileId' | 'letter' | 'status' | 'channel'>
): Promise<DetailsCheck> {
  const inLetter = request.letter.disclosed
  if (request.status !== 'draft' || request.channel === 'web_form' || !inLetter) return { state: 'current' }

  const now = await currentLetterDisclosure(vault, request)
  if (now && sameDetails(inLetter, now.identifiers)) return { state: 'current' }
  return { state: 'changed', inLetter, now: now?.identifiers ?? null }
}

export interface DisclosedRecord {
  /** The name, then each detail, labelled for reading. */
  list: DisclosedDetail[]
  /**
   * True when `list` is the record sealed with the request: what a letter
   * carries (from the day it was written), or what a web form was given
   * (from the day it was recorded as submitted). False when it is the
   * profile as it is now: a web-form draft, a letter drafted before lists
   * were sealed with letters, or a request sent before any were kept.
   */
  sealed: boolean
  /** With `sealed` false: how many chosen details have since been taken off the profile. */
  missing: number
}

/** What a request's page says the request discloses (or disclosed). */
export async function disclosedRecord(
  vault: UnlockedVault,
  request: Pick<RequestRecord, 'profileId' | 'letter' | 'channel' | 'brokerSlug' | 'kind'>
): Promise<DisclosedRecord> {
  if (request.letter.disclosed) return { list: request.letter.disclosed, sealed: true, missing: 0 }
  // A web form: with what its recorded fields add. A letter with no sealed list: the chosen details.
  const now =
    request.channel === 'web_form' ? await webFormDisclosure(vault, request) : await disclosedDetails(vault, request)
  return { list: now.list, sealed: false, missing: now.missing }
}
