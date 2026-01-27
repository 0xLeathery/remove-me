'use client'

import { useWizardStore } from '@/stores/wizard-store'
import { WizardStepper } from '@/components/forms/wizard/WizardStepper'
import { NameStep } from '@/components/forms/wizard/NameStep'
import { AddressesStep } from '@/components/forms/wizard/AddressesStep'
import { PhonesStep } from '@/components/forms/wizard/PhonesStep'
import { EmailsStep } from '@/components/forms/wizard/EmailsStep'
import { ReviewStep } from '@/components/forms/wizard/ReviewStep'

interface OnboardingWizardProps {
  userId: string
}

export function OnboardingWizard({ userId }: OnboardingWizardProps) {
  const step = useWizardStore((state) => state.step)

  const renderStep = () => {
    switch (step) {
      case 1:
        return <NameStep />
      case 2:
        return <AddressesStep />
      case 3:
        return <PhonesStep />
      case 4:
        return <EmailsStep />
      case 5:
        return <ReviewStep userId={userId} />
      default:
        return <NameStep />
    }
  }

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-2xl font-bold tracking-tight">Complete Your Profile</h2>
        <p className="text-muted-foreground">
          We need your personal information to search for and remove your data from broker sites.
        </p>
      </div>

      <WizardStepper currentStep={step} />

      {renderStep()}
    </div>
  )
}
