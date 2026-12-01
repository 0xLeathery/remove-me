import {
  AddressesCard,
  EmailsCard,
  FormerNamesCard,
  NameCard,
  PhonesCard,
  PlaceCard,
} from '@/components/profile/cards'
import { countryOptions } from '@/lib/countries'
import { listProfileDetails } from '@/lib/db/repositories/identifiers'
import { DEFAULT_COUNTRY, splitJurisdiction } from '@/lib/jurisdictions'
import { detailEntries } from '@/lib/profile/entries'
import { requireProfile } from '@/lib/profile/guard'
import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'Profile | remove-me' }

export default async function ProfilePage() {
  const vault = await requireUnlocked()
  const profile = await requireProfile(vault)

  const details = detailEntries(await listProfileDetails(vault, profile.id))
  // A profile from before the wizard may hold a place the app no longer offers: ask again.
  const place = splitJurisdiction(profile.jurisdiction) ?? { country: DEFAULT_COUNTRY, region: '' }
  // Country names come from the server, so the browser shows the same ones.
  const countries = countryOptions()

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Profile
      </h1>
      <p className="text-muted-foreground mt-2 max-w-2xl">
        The details a broker may hold you under. They are stored encrypted on this machine and
        are sent nowhere by this app. A letter mentions only the details you choose for it.
      </p>

      <div className="mt-6 grid max-w-3xl gap-6">
        <NameCard
          name={{
            firstName: profile.firstName,
            middleName: profile.middleName ?? '',
            lastName: profile.lastName,
          }}
        />
        <FormerNamesCard formerNames={details.formerNames} />
        <PlaceCard place={place} />
        <AddressesCard addresses={details.addresses} countries={countries} defaultCountry={place.country} />
        <PhonesCard phones={details.phones} defaultCountry={place.country} />
        <EmailsCard emails={details.emails} />
      </div>
    </section>
  )
}
