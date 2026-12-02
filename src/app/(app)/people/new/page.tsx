import Link from 'next/link'
import { redirect } from 'next/navigation'
import { OnboardingWizard } from '@/components/forms/wizard/OnboardingWizard'
import { PersonPage } from '@/components/profile/person-mark'
import { countryOptions } from '@/lib/countries'
import { countProfiles } from '@/lib/db/repositories/profiles'
import { requirePersonMark } from '@/lib/profile/guard'
import { MAX_PROFILES } from '@/lib/profile/types'

export const metadata = { title: 'Add a person | remove-me' }

/**
 * "Add a person": the onboarding wizard again, for one more person of the
 * household. Their profile is saved beside the others, with its own
 * details, country, requests and records, and becomes the active one.
 */
export default async function AddPersonPage() {
  const { mark } = await requirePersonMark()
  const held = countProfiles()
  // An empty vault starts with the first-run wizard.
  if (held === 0) redirect('/onboarding')

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <p className="text-sm">
          <Link href="/settings" prefetch={false} className="text-muted-foreground underline underline-offset-4">
            Settings
          </Link>
        </p>
        <h1 id="page-heading" className="mt-2 text-2xl font-bold tracking-tight">
          Add a person
        </h1>
        {held >= MAX_PROFILES ? (
          <p data-testid="people-full" className="mt-4 max-w-2xl">
            This vault already holds {MAX_PROFILES} people, which is the most it takes. To add someone,
            first remove a person from their Profile page.
          </p>
        ) : (
          <>
            <p className="text-muted-foreground mt-2 max-w-2xl">
              Enter the details of one more person of your household. They get a profile of their own:
              their own details, the brokers for where they live, and their own requests and records,
              kept apart from everyone else’s. Everything is stored encrypted on this machine and is
              sent nowhere by this app.
            </p>
            <p data-testid="shared-vault-note" className="text-muted-foreground mt-2 max-w-2xl">
              <strong>One passphrase opens everyone’s details.</strong> Anyone who can unlock this vault
              can read and change every person’s profile and requests. Add only people who are content
              with that.
            </p>
            {/* Country names come from the server, so the browser shows the same ones. */}
            <OnboardingWizard countries={countryOptions()} adding={{ held }} />
          </>
        )}
      </section>
    </PersonPage>
  )
}
