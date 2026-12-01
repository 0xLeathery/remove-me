'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { WIZARD_STEPS } from '@/stores/wizard-store'

/** Where the person is in the wizard: done steps ticked, the current one marked. */
export function WizardStepper({ currentStep }: { currentStep: number }) {
  return (
    <nav aria-label="Progress" className="mb-8">
      <ol className="flex items-start justify-between gap-2">
        {WIZARD_STEPS.map((label, index) => {
          const number = index + 1
          const isCompleted = currentStep > number
          const isCurrent = currentStep === number

          return (
            <li
              key={label}
              className="flex flex-1 flex-col items-center gap-2"
              aria-current={isCurrent ? 'step' : undefined}
            >
              <div
                className={cn(
                  'flex size-9 items-center justify-center rounded-full border-2 text-sm font-medium transition-colors',
                  isCompleted && 'border-primary bg-primary text-primary-foreground',
                  isCurrent && 'border-primary text-primary',
                  !isCompleted && !isCurrent && 'border-muted-foreground/30 text-muted-foreground'
                )}
              >
                {isCompleted ? <Check className="size-4" aria-hidden="true" /> : number}
              </div>
              <span
                className={cn(
                  'text-center text-xs',
                  isCurrent && 'text-primary font-medium',
                  !isCompleted && !isCurrent && 'text-muted-foreground'
                )}
              >
                {label}
                {isCompleted && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
