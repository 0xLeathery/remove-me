'use client'

import { useEffect } from 'react'
import { useUnsavedWarning } from '@/components/vault/unsaved-warning'
import type { CountryOption } from '@/lib/countries'
import { useWizardStore } from '@/stores/wizard-store'
import { ReviewStep } from './ReviewStep'
import { AddressesStep, EmailsStep, NameStep, PhonesStep, PlaceStep } from './steps'
import { WizardStepper } from './WizardStepper'

/**
 * The first-run wizard: name and former names, where you live, addresses,
 * phone numbers, email addresses, review. Entries are held in memory only
 * (see `wizard-store.ts`) until "Save profile" stores them all at once.
 *
 * Leaving the page loses them, so the person is warned first; a reload
 * starts the wizard again.
 */
export function OnboardingWizard({ countries }: { countries: readonly CountryOption[] }) {
  const step = useWizardStore((state) => state.step)
  const started = useWizardStore((state) => state.started)
  const reset = useWizardStore((state) => state.reset)

  useUnsavedWarning(started)

  // What was typed does not outlive the wizard.
  useEffect(() => reset, [reset])

  return (
    <div className="mx-auto mt-6 max-w-3xl">
      <WizardStepper currentStep={step} />
      {step === 1 && <NameStep />}
      {step === 2 && <PlaceStep />}
      {step === 3 && <AddressesStep countries={countries} />}
      {step === 4 && <PhonesStep />}
      {step === 5 && <EmailsStep />}
      {step === 6 && <ReviewStep countries={countries} />}
    </div>
  )
}
