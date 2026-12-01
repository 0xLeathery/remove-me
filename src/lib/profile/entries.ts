/**
 * A person's details as a form holds them: every box a string exactly as
 * typed ('' when empty). The wizard keeps these in memory between steps, the
 * profile cards edit them, and the server actions receive them and validate
 * them with `@/lib/validation/profile`.
 */
import type { AddressIdentifier, ProfileDetails } from '@/lib/db/repositories/identifiers'
import { DEFAULT_COUNTRY } from '@/lib/jurisdictions'
import { formatPhone } from './phone'
import type { AddressLabel } from './types'

export interface NameEntry {
  firstName: string
  middleName: string
  lastName: string
}

export interface FormerNameEntry {
  /** Set for a name that is already stored. */
  id?: string
  name: string
}

/** Where the person lives: decides which law their requests rely on. */
export interface PlaceEntry {
  country: string
  region: string
}

export interface AddressEntry {
  id?: string
  label: AddressLabel
  line1: string
  line2: string
  locality: string
  region: string
  postcode: string
  country: string
}

export interface PhoneEntry {
  id?: string
  number: string
}

export interface EmailEntry {
  id?: string
  address: string
  /** True for the one mailbox brokers should reply to. */
  isContact: boolean
}

/** Everything the onboarding wizard collects. */
export interface ProfileEntries {
  name: NameEntry
  formerNames: FormerNameEntry[]
  place: PlaceEntry
  addresses: AddressEntry[]
  phones: PhoneEntry[]
  emails: EmailEntry[]
}

export function emptyAddress(country: string = DEFAULT_COUNTRY): AddressEntry {
  return { label: 'home', line1: '', line2: '', locality: '', region: '', postcode: '', country }
}

export function emptyEntries(): ProfileEntries {
  return {
    name: { firstName: '', middleName: '', lastName: '' },
    formerNames: [],
    place: { country: DEFAULT_COUNTRY, region: '' },
    addresses: [],
    phones: [],
    emails: [{ address: '', isContact: true }],
  }
}

function addressEntry(identifier: AddressIdentifier): AddressEntry {
  const { address } = identifier
  return {
    id: identifier.id,
    label: address.label,
    line1: address.line1,
    line2: address.line2 ?? '',
    locality: address.locality,
    region: address.region ?? '',
    postcode: address.postcode ?? '',
    country: address.country,
  }
}

/** The stored identifiers as the profile cards' forms hold them. */
export function detailEntries(
  details: ProfileDetails
): Pick<ProfileEntries, 'formerNames' | 'addresses' | 'phones' | 'emails'> {
  return {
    formerNames: details.formerNames.map((item) => ({ id: item.id, name: item.value })),
    addresses: details.addresses.map(addressEntry),
    // Shown spaced for reading; it parses back to the same number.
    phones: details.phones.map((item) => ({ id: item.id, number: formatPhone(item.value) })),
    emails: details.emails.map((item) => ({ id: item.id, address: item.value, isContact: item.isContactMailbox })),
  }
}
