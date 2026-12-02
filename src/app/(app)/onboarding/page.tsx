import { redirect } from 'next/navigation'
import { OnboardingWizard } from '@/components/forms/wizard/OnboardingWizard'
import { PersonPage } from '@/components/profile/person-mark'
import { countryOptions } from '@/lib/countries'
import { profileExists } from '@/lib/db/repositories/profiles'
import { requirePersonMark } from '@/lib/profile/guard'

export const metadata = { title: 'Your details | remove-me' }

/**
 * First run: shown until a profile has been saved. Every screen that needs
 * a profile sends the person here (see `requireProfile`).
 */
export default async function OnboardingPage() {
  const { mark } = await requirePersonMark()
  if (profileExists()) redirect('/profile')

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
          Your details
        </h1>
        <p className="text-muted-foreground mt-2 max-w-2xl">
          A broker can only act on a request if it can find your records, so the letters name the
          details you choose to give. Everything here is stored encrypted on this machine and is
          sent nowhere by this app. You decide, request by request, which details a broker is told.
        </p>
        {/* Country names come from the server, so the browser shows the same ones. */}
        <OnboardingWizard countries={countryOptions()} />
      </section>
    </PersonPage>
  )
}
