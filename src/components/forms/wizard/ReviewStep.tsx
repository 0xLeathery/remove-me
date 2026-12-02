'use client'

import { useState, useTransition } from 'react'
import { Loader2, Pencil } from 'lucide-react'
import { createProfileAction } from '@/app/(app)/onboarding/actions'
import { addPersonAction } from '@/app/(app)/people/actions'
import {
  AddressList,
  EmailList,
  FormerNameList,
  NameSummary,
  PhoneList,
  PlaceSummary,
} from '@/components/profile/details'
import { PersonChangedReload, usePersonMark } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { noteDocumentLeaving } from '@/components/vault/browser-state'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { CountryOption } from '@/lib/countries'
import { useWizardStore } from '@/stores/wizard-store'

function Section({
  title,
  step,
  children,
}: {
  title: string
  /** The wizard step that edits this section. */
  step: number
  children: React.ReactNode
}) {
  const setStep = useWizardStore((state) => state.setStep)
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>{title}</h3>
        </CardTitle>
        <CardAction>
          <Button type="button" variant="ghost" size="sm" onClick={() => setStep(step)}>
            <Pencil aria-hidden="true" />
            Edit<span className="sr-only"> {title.toLowerCase()}</span>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

/**
 * The last step: everything entered, and the one button that stores it.
 * Nothing has been saved before this point.
 */
export function ReviewStep({
  countries,
  adding,
}: {
  countries: readonly CountryOption[]
  /** For "Add a person": how many people the vault held when the page was opened. */
  adding?: { held: number }
}) {
  const { entries, setStep, reset } = useWizardStore()
  const [saving, startTransition] = useTransition()
  const [problems, setProblems] = useState<string[]>([])
  // The page's person mark: the save is refused once the session has moved on from this page.
  const mark = usePersonMark()

  const save = () => {
    setProblems([])
    startTransition(async () => {
      // The first profile of the vault, or one more person beside those it holds.
      const result = adding
        ? await addPersonAction(entries, adding.held, mark)
        : await createProfileAction(entries, mark)
      if (result.ok) {
        // Saved: leave without the "unsaved entries" prompt, by a full page
        // load so that nothing typed into the wizard stays in the tab's memory.
        noteDocumentLeaving()
        reset()
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full page load, see above
        window.location.assign('/dashboard')
        return
      }
      setProblems([result.error, ...new Set(Object.values(result.fieldErrors ?? {}))])
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Review and save</h2>
        <p className="text-muted-foreground text-sm">
          {adding
            ? 'Nothing has been saved yet. Check these details, then save them into the vault as this person’s profile.'
            : 'Nothing has been saved yet. Check your details, then save them into the vault.'}
        </p>
      </div>

      <Section title="Name" step={1}>
        <NameSummary name={entries.name} />
      </Section>
      <Section title="Former names" step={1}>
        <FormerNameList names={entries.formerNames} />
      </Section>
      <Section title="Where you live" step={2}>
        <PlaceSummary place={entries.place} />
      </Section>
      <Section title="Addresses" step={3}>
        <AddressList addresses={entries.addresses} countries={countries} />
      </Section>
      <Section title="Phone numbers" step={4}>
        <PhoneList phones={entries.phones} />
      </Section>
      <Section title="Email addresses" step={5}>
        <EmailList emails={entries.emails} />
      </Section>

      <div role="alert" aria-live="assertive" className="text-destructive space-y-1 text-sm empty:hidden">
        {problems.map((problem) => (
          <p key={problem}>{problem}</p>
        ))}
      </div>
      <PersonChangedReload answers={problems.map((error) => ({ error }))} />

      <div className="flex justify-between pt-2">
        <Button type="button" variant="outline" onClick={() => setStep(5)} disabled={saving}>
          Back
        </Button>
        <Button type="button" onClick={save} disabled={saving}>
          {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save profile
        </Button>
      </div>
    </div>
  )
}
