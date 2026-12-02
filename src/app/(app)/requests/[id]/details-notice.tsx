'use client'

import { useActionState, useState } from 'react'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import type { DetailsCheck } from '@/lib/requests/disclosed'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { rewriteLetterAction, type LetterState } from '../actions'

const initialState: LetterState = {}

function Details({ list, testId }: { list: { label: string; value: string }[]; testId: string }) {
  return (
    <dd data-testid={testId}>
      <ul>
        {list.map((detail, index) => (
          <li key={index} className="break-all">
            {detail.label}: {detail.value}
          </li>
        ))}
      </ul>
    </dd>
  )
}

/**
 * Shown on a draft letter whose details the profile no longer gives: one
 * of them was changed, or taken off the profile, after the letter was
 * written. The letter still carries what it was written with.
 *
 * Both lists are shown. The person can send the letter as it is (the
 * record of what it disclosed is the list sealed with the letter, so the
 * two agree), or press "Write the letter again with my current details",
 * which makes the letter and that list again from the template. That
 * loses any wording they changed, so it asks once, saying so, first.
 */
export function DetailsNotice({
  id,
  check,
  canRewrite,
  serverToday,
}: {
  id: string
  check: Extract<DetailsCheck, { state: 'changed' }>
  /**
   * False when the letter cannot be written again from what is stored (a
   * correction drafted before its text was kept apart from the letter, or
   * a template version this app no longer carries).
   */
  canRewrite: boolean
  /** The server's date, as `YYYY-MM-DD`. Used until the browser's own date is known. */
  serverToday: string
}) {
  const [state, formAction, pending] = useActionState(rewriteLetterAction, initialState)
  const [asking, setAsking] = useState(false)
  const hydrated = useHydrated()
  // The letter written again carries the person's own date.
  const today = useToday(serverToday)

  return (
    <form
      action={formAction}
      method="post"
      role="note"
      data-testid="details-changed"
      className="mt-6 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="today" value={today} />
      <p>
        <strong>Your details have changed since this letter was written.</strong> The letter below
        still carries the details it was written with.
      </p>
      <dl className="mt-3 space-y-2">
        <div>
          <dt className="font-medium">The letter has</dt>
          <Details list={check.inLetter} testId="details-in-letter" />
        </div>
        {check.now && (
          <div>
            <dt className="font-medium">Your profile has now</dt>
            <Details list={check.now} testId="details-now" />
          </div>
        )}
      </dl>
      <p className="mt-3">
        You can send the letter as it is: the record of what this request disclosed will then show
        what the letter carried.{' '}
        {check.now && canRewrite
          ? 'Or write it again with your current details. That replaces the letter with a fresh one from the template, so any changes you made to its wording are lost.'
          : 'This letter cannot be written again from here. To use your current details, discard this draft and prepare the request again.'}
      </p>

      {check.now &&
        canRewrite &&
        (asking ? (
          <div role="group" aria-labelledby="rewrite-question" className="mt-3 space-y-3">
            <p id="rewrite-question">
              <strong>Write the letter again?</strong> The subject and the letter are replaced by the
              template’s wording with your current details, dated today. Any changes you made to the
              wording are lost and cannot be brought back.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={pending}>
                {pending ? 'Writing…' : 'Yes, write it again'}
              </Button>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setAsking(false)}>
                Keep the letter as it is
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" className="mt-3" disabled={!hydrated} onClick={() => setAsking(true)}>
            Write the letter again with my current details
          </Button>
        ))}
      <p role="alert" aria-live="assertive" className="text-destructive mt-2 text-sm empty:hidden">
        {!pending ? state.error : ''}
      </p>
      <PersonField answers={[pending ? null : state]} />
    </form>
  )
}
