'use client'

import type { FieldValues, UseFormReturn } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { noteTyping } from '@/components/vault/activity'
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
            onChange={() => {
              // The first keystroke anywhere means there is something to lose.
              if (!useWizardStore.getState().started) useWizardStore.setState({ started: true })
              // Nothing is sent to the server until the last step: tell it
              // now and then that someone is here, or a slow typist would
              // find the vault locked at "Save profile".
              noteTyping()
            }}
          >
            {/*
              Off until the page's scripts have loaded, like the button
              below. These boxes are filled in by script: what is typed
              into one before the script runs is unknown to it, and it
              writes its own empty value back over the entry (a name typed
              the instant the wizard appeared was lost that way). Only the
              first step is ever in the server's HTML; later steps are
              drawn by the script and are on from the start.
            */}
            <fieldset disabled={!hydrated} className="min-w-0 space-y-6">
              {children}
            </fieldset>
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
