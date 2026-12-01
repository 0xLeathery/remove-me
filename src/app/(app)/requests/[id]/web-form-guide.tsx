'use client'

import { useActionState, useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { withArticle } from '@/lib/requests/labels'
import { DETAILS_FIELD, VERSION_FIELD } from '@/lib/requests/version'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { markSubmittedAction, type LetterState } from '../actions'
import { ChangedElsewhere } from './changed-elsewhere'
import { CopyValueButton } from './copy-value-button'

/** One field of the broker's form, with what the person chose to put in it. */
export interface GuideField {
  /** The field's label on the broker's form. */
  label: string
  /** Whether the form insists on it. */
  required: boolean
  /** False when nothing in a profile belongs in this field (a comments box). */
  mapped: boolean
  /** What kind of detail it takes, in words: "phone number". */
  takes: string
  /** The person's matching details chosen for this request. Often one, sometimes none. */
  values: string[]
  /**
   * With no values: what to say in place of "You did not choose ... for
   * this request", for a field that is empty for another reason (a middle
   * name the form does not require, an address with no second line).
   */
  note?: string
}

export interface GuideDetail {
  label: string
  value: string
}

interface WebFormGuideProps {
  id: string
  /**
   * The request as the page read it (`versionOf`). It goes back with "I've
   * submitted it"; the server records nothing when the request has changed
   * since. Unlike the letter editor this page holds no wording of its own:
   * what it shows and the version come from the same render.
   */
  version: string
  /**
   * The stamp of the details this page shows (`detailsStamp`). It goes
   * back with "I've submitted it": what is recorded as disclosed is the
   * list the page showed, and when the profile has been edited since, the
   * server records nothing and says to reload.
   */
  detailsShown: string
  brokerName: string
  /**
   * True when the web form is the only way the broker's entry gives for
   * this kind of request. False when the person chose it over a letter, or
   * when the registry no longer says.
   */
  onlyChannel: boolean
  /** What the request asks for, in plain words: "access to my information". `null` for a kind with no such words. */
  asks: string | null
  /** For a correction: what the person said is wrong and what it should say. */
  correction?: string
  /** The broker's form. `null` when the registry no longer has it. */
  formUrl: string | null
  /** One sentence the registry records about this form (plain text), or `null`. */
  formNote: string | null
  /** The form's fields in the form's order, or `null` when they have not been recorded. */
  fields: GuideField[] | null
  /** Details chosen for this request that no recorded field takes (all of them when `fields` is `null`). */
  details: GuideDetail[]
  serverToday: string
}

const initialState: LetterState = {}

/**
 * A broker's own web form, done by the person: the link, what the request
 * asks for (with their correction text to copy, for a correction), their
 * details beside each field to copy across, and a place to record the day
 * they submitted it. This app opens nothing and submits nothing.
 */
export function WebFormGuide({
  id,
  version,
  detailsShown,
  brokerName,
  onlyChannel,
  asks,
  correction,
  formUrl,
  formNote,
  fields,
  details,
  serverToday,
}: WebFormGuideProps) {
  const [state, formAction, pending] = useActionState(markSubmittedAction, initialState)
  const today = useToday(serverToday)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const hydrated = useHydrated()

  return (
    <div className="mt-6 max-w-2xl space-y-6">
      <p role="note" data-testid="no-submit-notice" className="rounded-lg border p-4 text-sm">
        <strong>This app does not submit anything.</strong>{' '}
        {onlyChannel
          ? `${brokerName} takes this request only through its own web form.`
          : `This request goes through ${brokerName}’s own web form.`}{' '}
        Open the form yourself, copy your details across, and submit it there. Then record the
        date below so the reply can be tracked.
      </p>

      <div className="text-sm">
        <h2 className="text-muted-foreground text-xs tracking-wide uppercase">1. Open the broker’s form</h2>
        {formUrl ? (
          <p className="mt-1">
            <a
              href={formUrl}
              target="_blank"
              rel="noreferrer noopener"
              data-testid="form-link"
              className="break-all underline underline-offset-4"
            >
              {formUrl}
            </a>{' '}
            <span className="text-muted-foreground">(opens the broker’s site in a new tab)</span>
          </p>
        ) : (
          <p className="mt-1">The registry no longer lists a form for this broker.</p>
        )}
        {formUrl && formNote && (
          <p role="note" data-testid="form-note" className="mt-2 rounded-lg border p-3">
            <span className="font-medium">About this form:</span> {formNote}
          </p>
        )}
      </div>

      {asks && (
        <div className="text-sm">
          <h2 className="text-muted-foreground text-xs tracking-wide uppercase">2. Say what you are asking for</h2>
          <p className="mt-1">
            This request is for: <strong data-testid="form-asks">{asks}</strong>. Where the form
            asks what your request is about, choose or write that. The form may word it differently.
          </p>
          {correction && (
            <div data-testid="form-correction" className="mt-3 rounded-lg border p-3">
              <p className="font-medium">Your correction</p>
              <p className="text-muted-foreground mt-1">
                What you said is wrong and what it should say. Copy it into the form where it asks
                for the details of your request.
              </p>
              <p data-testid="correction-text" className="mt-2 break-words whitespace-pre-wrap">
                {correction}
              </p>
              <p className="mt-2">
                <CopyValueButton value={correction} what="your correction" />
              </p>
            </div>
          )}
        </div>
      )}

      <div className="text-sm">
        <h2 className="text-muted-foreground text-xs tracking-wide uppercase">
          {asks ? '3' : '2'}. Copy your details into it
        </h2>
        {fields ? (
          <ol data-testid="form-fields" className="mt-2 space-y-3">
            {fields.map((field, index) => (
              <li key={index} data-testid="form-field" className="rounded-lg border p-3">
                <p className="font-medium">
                  {field.label}
                  {field.required && <span className="text-muted-foreground font-normal"> (the form requires this)</span>}
                </p>
                {!field.mapped ? (
                  <p className="text-muted-foreground mt-1">
                    Nothing from your profile goes here. Leave it empty, or write your own.
                  </p>
                ) : field.values.length === 0 && field.note ? (
                  <p className="text-muted-foreground mt-1">{field.note}</p>
                ) : field.values.length === 0 ? (
                  <p className="text-muted-foreground mt-1">
                    You did not choose {withArticle(field.takes)} for this request.
                    {field.required
                      ? ' Type it into the form yourself, or discard this draft and prepare the request again with one ticked.'
                      : ' Leave it empty unless you want the broker to have it.'}
                  </p>
                ) : (
                  <ul className="mt-1 space-y-2">
                    {field.values.map((value, position) => (
                      <li key={position} className="flex flex-wrap items-center gap-3">
                        <span data-testid="field-value" className="break-all">
                          {value}
                        </span>
                        <CopyValueButton value={value} what={field.label} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p data-testid="fields-not-recorded" className="mt-1">
            The fields of this form have not been recorded, so this app cannot tell you which of
            your details goes where. These are the details you chose for this request: copy the
            ones the form asks for.
          </p>
        )}

        {details.length > 0 && (
          <div className="mt-4">
            {fields && (
              <p className="text-muted-foreground">
                You also chose these for this request. No field recorded for this form takes them;
                use them only if the form asks.
              </p>
            )}
            <ul data-testid="chosen-details" className="mt-2 space-y-2">
              {details.map((detail, index) => (
                <li key={index} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                  <span className="font-medium">{detail.label}:</span>
                  <span data-testid="detail-value" className="break-all">
                    {detail.value}
                  </span>
                  <CopyValueButton value={detail.value} what={detail.label} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <form action={formAction} method="post">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="today" value={today} />
        <input type="hidden" name={VERSION_FIELD} value={version} />
        <input type="hidden" name={DETAILS_FIELD} value={detailsShown} />
        <ScriptFields labelledBy="submitted-legend" className="rounded-xl border p-6">
          <legend id="submitted-legend" className="px-2 text-sm font-semibold">
            {asks ? '4' : '3'}. After you have submitted it
          </legend>
          <p className="text-muted-foreground text-sm">
            Record the date you submitted the form. The reply is then due after the usual time,
            and the dashboard shows when it is late.
          </p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="space-y-2">
              <Label htmlFor="sentDate">Date submitted</Label>
              <Input
                id="sentDate"
                name="sentDate"
                type="date"
                className="w-44"
                value={pickedDate ?? today}
                onChange={(event) => setPickedDate(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={pending || !hydrated}>
              {pending ? 'Recording…' : 'I’ve submitted it'}
            </Button>
          </div>
          <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
            {!pending && !state.stale ? state.error : ''}
          </p>
          <PersonField answers={[pending ? null : state]} />
          {!pending && state.stale && state.error && <ChangedElsewhere message={state.error} />}
        </ScriptFields>
      </form>
    </div>
  )
}
