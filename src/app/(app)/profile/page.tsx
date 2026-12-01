import {
  AddressesCard,
  EmailsCard,
  FormerNamesCard,
  NameCard,
  PhonesCard,
  PlaceCard,
} from '@/components/profile/cards'
import { PersonPage } from '@/components/profile/person-mark'
import { countryOptions } from '@/lib/countries'
import { listProfileDetails } from '@/lib/db/repositories/identifiers'
import { countProfiles } from '@/lib/db/repositories/profiles'
import { DEFAULT_COUNTRY, splitJurisdiction } from '@/lib/jurisdictions'
import { detailEntries } from '@/lib/profile/entries'
import { requireProfile } from '@/lib/profile/guard'
import { getUnlockMethod } from '@/lib/vault'
import { orUnreadableValue } from '../unreadable-value'
import { RemovePerson } from './remove-person'

export const metadata = { title: 'Profile | remove-me' }

/**
 * The profile page. When one of the person's stored details does not open,
 * a notice says that a detail cannot be read, in place of an error page.
 */
export default function ProfilePage() {
  return orUnreadableValue(profilePage)
}

async function profilePage() {
  const { vault, profile, mark } = await requireProfile()

  const details = detailEntries(await listProfileDetails(vault, profile.id))
  // A profile from before the wizard may hold a place the app no longer offers: ask again.
  const place = splitJurisdiction(profile.jurisdiction) ?? { country: DEFAULT_COUNTRY, region: '' }
  // Country names come from the server, so the browser shows the same ones.
  const countries = countryOptions()
  const onlyPerson = countProfiles() <= 1
  // Removal asks again for the secret the session was unlocked with (the server decides the same way).
  const withRecoveryKey = (await getUnlockMethod()) === 'recovery_key'

  return (
    <PersonPage mark={mark}>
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

        <section
          aria-labelledby="remove-heading"
          data-testid="remove-person"
          className="border-destructive/40 mt-8 max-w-3xl rounded-xl border p-6"
        >
          <h2 id="remove-heading" className="text-lg font-semibold">
            Remove this person
          </h2>
          {onlyPerson ? (
            <p data-testid="remove-person-last" className="text-muted-foreground mt-2 text-sm">
              {profile.firstName} is the only person in this vault, so they cannot be removed. To remove
              everything, use “Delete everything” in Settings.
            </p>
          ) : (
            <>
              <p className="text-muted-foreground mt-2 text-sm">
                Removes {profile.firstName} from this vault: their profile and every detail in it, every
                request of theirs with its history and complaints, and their record of other actions.
                Nobody else in the vault is affected. This cannot be undone, and a backup you downloaded
                earlier is not changed. It does not tell any broker anything: requests they have sent
                stay with the companies they went to.
              </p>
              <RemovePerson firstName={profile.firstName} withRecoveryKey={withRecoveryKey} />
            </>
          )}
        </section>
      </section>
    </PersonPage>
  )
}
