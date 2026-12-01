'use client'

import type { FieldValues, UseFormReturn } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { useHydrated } from '@/lib/use-hydrated'
import { useWizardStore } from '@/stores/wizard-store'

interface StepFrameProps<Values extends FieldValues> {
  title: string
  description: string
  form: UseFormReturn<Values>
  /** Called with the step's entries, as typed, once they pass the checks. */
  onNext: (values: Values) => void
  /** Called with the step's entries as they stand (checked or not). Leave out on the first step. */
  onBack?: (values: Values) => void
  children: React.ReactNode
}

/** The card, heading and Back/Next buttons every entry step of the wizard shares. */
export function StepFrame<Values extends FieldValues>({
  title,
  description,
  form,
  onNext,
  onBack,
  children,
}: StepFrameProps<Values>) {
  const hydrated = useHydrated()

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form
            noValidate
            // Never the browser's own submission with the entries in the
            // address bar: a script handles this form, and until it has
            // loaded the button below stays off.
            method="post"
            className="space-y-6"
            onSubmit={form.handleSubmit(() => onNext(form.getValues()))}
            // The first keystroke anywhere means there is something to lose.
            onChange={() => {
              if (!useWizardStore.getState().started) useWizardStore.setState({ started: true })
            }}
          >
            {children}
            <div className="flex justify-between pt-2">
              {onBack ? (
                <Button type="button" variant="outline" onClick={() => onBack(form.getValues())}>
                  Back
                </Button>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={!hydrated}>
                Next
              </Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}
