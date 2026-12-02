'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { noteTyping } from '@/components/vault/activity'
import { useUnsavedWarning } from '@/components/vault/unsaved-warning'
import { CHANNEL_CHOICES, KIND_CHOICES } from '@/lib/requests/labels'
import { CORRECTION_MAX_LENGTH } from '@/lib/requests/limits'
import type { KindOption } from '@/lib/requests/prepare'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { prepareRequestAction, type PrepareState } from '../../actions'

/** One of the person's details that a request may disclose, or not. */
export interface DetailChoice {
  /** The identifier's ID. */
  id: string
  /** `Former name`, `Other email`, `Phone` or `Address`. */
  group: string
  value: string
}

interface PrepareFormProps {
  slug: string
  brokerName: string
  /** What can be prepared for this broker. Never empty. */
  options: KindOption[]
  /** The name every request gives. */
  name: string
  contactEmail: string
  choices: DetailChoice[]
  /** The details the broker says it needs, in words, or `null`. */
  needs: string | null
  /** The ID of the open draft for a kind, when there is one. */
  openDrafts: Record<string, string>
  serverToday: string
}

const initialState: PrepareState = {}

const fieldset = 'rounded-xl border p-6'
const legend = 'px-2 text-sm font-semibold'
const choiceRow = 'flex items-start gap-3'
const box = 'mt-1 size-4 shrink-0'

/**
 * What to ask for, how it goes, and which details it discloses.
 *
 * The name and the contact email are always given: a broker cannot find or
 * answer anyone without them. Every other detail is off until ticked.
 * Handled by script only: the button stays off until the page's scripts
 * have loaded, and nothing is checked until it is pressed.
 */
export function PrepareForm({
  slug,
  brokerName,
  options,
  name,
  contactEmail,
  choices,
  needs,
  openDrafts,
  serverToday,
}: PrepareFormProps) {
  const [state, formAction, pending] = useActionState(prepareRequestAction, initialState)
  const [kind, setKind] = useState<string>(options[0].kind)
  const [chosenChannel, setChosenChannel] = useState<string | null>(null)
  const [correction, setCorrection] = useState('')
  const hydrated = useHydrated()
  const today = useToday(serverToday)

  const option = options.find((candidate) => candidate.kind === kind) ?? options[0]
  // A channel chosen for one kind may not exist for the next: fall back to the first.
  const channel = option.channels.find((candidate) => candidate === chosenChannel) ?? option.channels[0]
  const openDraft = openDrafts[option.kind]
  const asksForCorrection = option.kind === 'correction' && !openDraft

  useUnsavedWarning(asksForCorrection && correction.trim().length > 0 && !pending)

  return (
    <form action={formAction} method="post" className="mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="today" value={today} />
      {/* Off until the page's scripts have loaded: the choices and the correction are held by script. */}
      <ScriptFields label={`What to prepare for ${brokerName}`} className="space-y-6">

        <fieldset className={fieldset}>
          <legend className={legend}>What to ask for</legend>
          <div className="space-y-4">
            {options.map((candidate) => (
              <label key={candidate.kind} className={choiceRow}>
                <input
                  type="radio"
                  name="kind"
                  value={candidate.kind}
                  className={box}
                  checked={candidate.kind === option.kind}
                  onChange={() => setKind(candidate.kind)}
                />
                <span>
                  <span className="font-medium">
                    {KIND_CHOICES[candidate.kind].title} ({candidate.legalBasis})
                  </span>
                  <span className="text-muted-foreground block text-sm">{KIND_CHOICES[candidate.kind].detail}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {openDraft ? (
          <p role="note" data-testid="open-draft-note" className="rounded-lg border p-4 text-sm">
            You already have a draft of this request to {brokerName}. Preparing it again opens that
            draft; it is not written a second time. To start over with other details, open the draft
            and discard it first.
          </p>
        ) : (
          <>
            <fieldset className={fieldset}>
              <legend className={legend}>How it will go</legend>
              {option.channels.length > 1 ? (
                <div className="space-y-3">
                  {option.channels.map((candidate) => (
                    <label key={candidate} className={choiceRow}>
                      <input
                        type="radio"
                        name="channel"
                        value={candidate}
                        className={box}
                        checked={candidate === channel}
                        onChange={() => setChosenChannel(candidate)}
                      />
                      <span>{CHANNEL_CHOICES[candidate]}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <>
                  {/* One channel in the list means the broker's entry gives one way for this kind:
                      a channel is offered only for the kinds its entry says it takes. */}
                  <input type="hidden" name="channel" value={channel} />
                  <p className="text-sm">{CHANNEL_CHOICES[channel]}. This broker takes this request no other way.</p>
                </>
              )}
              {channel === 'web_form' && (
                <p className="text-muted-foreground mt-3 text-sm">
                  No letter is written for a web form. The next screen shows the form’s link and your
                  details to copy into it. You fill in and submit the form yourself.
                </p>
              )}
            </fieldset>

            <fieldset className={fieldset}>
              <legend className={legend}>Details to disclose</legend>
              <p className="text-muted-foreground text-sm">
                The broker sees only what is ticked here. Your name and contact email are always
                given, so the broker can find your records and answer you.
              </p>
              {needs && (
                <p data-testid="needs-hint" className="mt-2 text-sm">
                  {brokerName} says it needs your {needs}.
                </p>
              )}
              <ul className="mt-4 space-y-3">
                <li>
                  <label className={choiceRow}>
                    <input type="checkbox" className={box} checked disabled readOnly />
                    <span>
                      <span className="text-muted-foreground block text-xs tracking-wide uppercase">Name (always given)</span>
                      {name}
                    </span>
                  </label>
                </li>
                <li>
                  <label className={choiceRow}>
                    <input type="checkbox" className={box} checked disabled readOnly />
                    <span>
                      <span className="text-muted-foreground block text-xs tracking-wide uppercase">
                        Contact email (always given)
                      </span>
                      <span className="break-all">{contactEmail}</span>
                    </span>
                  </label>
                </li>
                {choices.map((choice) => (
                  <li key={choice.id}>
                    <label className={choiceRow}>
                      <input type="checkbox" name="identifier" value={choice.id} className={box} />
                      <span>
                        <span className="text-muted-foreground block text-xs tracking-wide uppercase">{choice.group}</span>
                        <span className="break-words">{choice.value}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {choices.length === 0 && (
                <p className="text-muted-foreground mt-4 text-sm">
                  Your profile holds no other details. Add addresses, phone numbers, other email
                  addresses or former names on the{' '}
                  <Link href="/profile" prefetch={false} className="underline underline-offset-4">
                    Profile
                  </Link>{' '}
                  page if a broker may hold you under them.
                </p>
              )}
            </fieldset>

            {asksForCorrection && (
              <div className="space-y-2">
                <Label htmlFor="correction">What is wrong, and what it should say</Label>
                <p id="correction-hint" data-testid="correction-hint" className="text-muted-foreground text-sm">
                  {channel === 'web_form'
                    ? 'The next screen shows this for you to copy into the broker’s form.'
                    : 'This goes into the letter as you write it.'}{' '}
                  Give only what the broker needs to make the correction.
                </p>
                <textarea
                  id="correction"
                  name="correction"
                  rows={5}
                  maxLength={CORRECTION_MAX_LENGTH}
                  aria-describedby="correction-hint"
                  className="border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
                  value={correction}
                  onChange={(event) => {
                    setCorrection(event.target.value)
                    noteTyping()
                  }}
                />
              </div>
            )}
          </>
        )}

        <div className="space-y-2">
          <Button type="submit" disabled={pending || !hydrated}>
            {pending ? 'Preparing…' : openDraft ? 'Open the draft' : 'Prepare request'}
          </Button>
          <p role="alert" aria-live="assertive" className="text-destructive min-h-5 text-sm">
            {!pending ? state.error : ''}
          </p>
          <PersonField answers={[pending ? null : state]} />
        </div>
      </ScriptFields>
    </form>
  )
}
