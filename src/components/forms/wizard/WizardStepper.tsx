'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

interface WizardStepperProps {
  currentStep: number
  totalSteps?: number
}

const steps = [
  { number: 1, label: 'Your Name' },
  { number: 2, label: 'Addresses' },
  { number: 3, label: 'Phone Numbers' },
  { number: 4, label: 'Email Addresses' },
  { number: 5, label: 'Review & Save' },
]

export function WizardStepper({ currentStep, totalSteps = 5 }: WizardStepperProps) {
  return (
    <nav aria-label="Wizard progress" className="mb-8">
      <ol className="flex items-center justify-between gap-2">
        {steps.slice(0, totalSteps).map((step, index) => {
          const isCompleted = currentStep > step.number
          const isCurrent = currentStep === step.number

          return (
            <li key={step.number} className="flex flex-1 items-center">
              <div className="flex flex-col items-center gap-2 w-full">
                {/* Step indicator */}
                <div
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-full border-2 text-sm font-medium transition-colors',
                    isCompleted && 'border-primary bg-primary text-primary-foreground',
                    isCurrent && 'border-primary text-primary',
                    !isCompleted && !isCurrent && 'border-muted-foreground/30 text-muted-foreground'
                  )}
                  aria-current={isCurrent ? 'step' : undefined}
                >
                  {isCompleted ? (
                    <Check className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    step.number
                  )}
                </div>

                {/* Step label */}
                <span
                  className={cn(
                    'text-xs text-center',
                    isCurrent && 'font-medium text-primary',
                    isCompleted && 'text-foreground',
                    !isCompleted && !isCurrent && 'text-muted-foreground'
                  )}
                >
                  {step.label}
                </span>
              </div>

              {/* Connector line */}
              {index < totalSteps - 1 && (
                <div
                  className={cn(
                    'h-0.5 flex-1 mx-2 -mt-6',
                    isCompleted ? 'bg-primary' : 'bg-muted-foreground/30'
                  )}
                  aria-hidden="true"
                />
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
