import { Mail, MapPin, Phone, UserRound } from 'lucide-react'
import { ADDRESS_LABEL_NAMES } from '@/components/forms/fields/AddressField'
import type { CountryOption } from '@/lib/countries'
import { describeJurisdiction, toJurisdiction } from '@/lib/jurisdictions'
import type {
  AddressEntry,
  EmailEntry,
  FormerNameEntry,
  NameEntry,
  PhoneEntry,
  PlaceEntry,
} from '@/lib/profile/entries'

/**
 * Read-only views of a person's details, shared by the profile cards and
 * the wizard's review step. They show entries as given.
 */

const none = 'text-muted-foreground text-sm'

export function NameSummary({ name }: { name: NameEntry }) {
  return (
    <p className="text-lg font-medium" data-testid="profile-name">
      {[name.firstName, name.middleName, name.lastName].filter(Boolean).join(' ')}
    </p>
  )
}

export function PlaceSummary({ place }: { place: PlaceEntry }) {
  const jurisdiction = toJurisdiction(place.country, place.region)
  return <p data-testid="profile-place">{jurisdiction ? describeJurisdiction(jurisdiction) : 'Not chosen'}</p>
}

export function FormerNameList({ names }: { names: readonly FormerNameEntry[] }) {
  if (names.length === 0) return <p className={none}>No former names.</p>
  return (
    <ul className="space-y-2">
      {names.map((entry, index) => (
        <li key={entry.id ?? index} className="flex items-center gap-3">
          <UserRound aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
          <span>{entry.name}</span>
        </li>
      ))}
    </ul>
  )
}

/** The lines of an address as written on an envelope. */
function lines(address: AddressEntry, countries: readonly CountryOption[]): string[] {
  const place = [address.locality, address.region, address.postcode].filter(Boolean).join(' ')
  const country = countries.find((item) => item.code === address.country)?.name ?? address.country
  return [address.line1, address.line2, place, country].filter(Boolean)
}

export function AddressList({
  addresses,
  countries,
}: {
  addresses: readonly AddressEntry[]
  countries: readonly CountryOption[]
}) {
  if (addresses.length === 0) return <p className={none}>No addresses.</p>
  return (
    <ul className="space-y-4">
      {addresses.map((address, index) => (
        <li key={address.id ?? index} className="flex items-start gap-3">
          <MapPin aria-hidden="true" className="text-muted-foreground mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-medium">{ADDRESS_LABEL_NAMES[address.label]}</p>
            <p className="text-muted-foreground text-sm">{lines(address, countries).join(', ')}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function PhoneList({ phones }: { phones: readonly PhoneEntry[] }) {
  if (phones.length === 0) return <p className={none}>No phone numbers.</p>
  return (
    <ul className="space-y-2">
      {phones.map((phone, index) => (
        <li key={phone.id ?? index} className="flex items-center gap-3">
          <Phone aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
          <span>{phone.number}</span>
        </li>
      ))}
    </ul>
  )
}

export function EmailList({ emails }: { emails: readonly EmailEntry[] }) {
  if (emails.length === 0) return <p className={none}>No email addresses.</p>
  return (
    <ul className="space-y-2">
      {emails.map((email, index) => (
        <li key={email.id ?? index} className="flex items-start gap-3">
          <Mail aria-hidden="true" className="text-muted-foreground mt-0.5 size-5 shrink-0" />
          <div>
            <p>{email.address}</p>
            {email.isContact && <p className="text-muted-foreground text-sm">Brokers reply to this address</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}
