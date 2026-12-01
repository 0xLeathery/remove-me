'use client'

import { useActionState } from 'react'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { withArticle } from '@/lib/requests/labels'
import type { RecipientCheck } from '@/lib/requests/recipient'
import { useHydrated } from '@/lib/use-hydrated'
import { updateComplaintRecipientAction, updateRecipientAction, type LetterState } from '../actions'

const initialState: LetterState = {}

const amber =
  'max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100'

const CHANNEL_THINGS: Record<string, string> = {
  email: 'email address',
  post: 'postal address',
  web_form: 'web form',
}

/** The same notice for the two things that have a recipient: a draft request, and a complaint not yet sent. */
const WHAT = {
  draft: {
    action: updateRecipientAction,
    thing: 'draft',
    discard: 'Discard this draft. If the broker is on the Brokers page, prepare the request again from there.',
  },
  complaint: {
    action: updateComplaintRecipientAction,
    thing: 'complaint',
    discard:
      'Discard this complaint. For an address to complain to, look in the company’s own privacy policy.',
  },
} as const

/**
 * Shown on a draft whose recipient is no longer what the registry says,
 * and on a complaint that has not been sent (`what="complaint"`).
 *
 * - `changed`: the entry gives another address. Both are shown, and "Use
 *   the current details" puts the entry's on the draft.
 * - `unavailable`: the broker has left the registry, is no longer verified,
 *   or no longer gives this channel. The draft cannot be recorded as sent
 *   (the server refuses it too), and the page shows no way to send it.
 */
export function RecipientNotice({
  id,
  brokerName,
  channel,
  check,
  what = 'draft',
}: {
  id: string
  brokerName: string
  /** The draft's channel: `email`, `post` or `web_form`. */
  channel: string
  check: Exclude<RecipientCheck, { state: 'current' }>
  /** What the notice is about. Fixed for the life of the notice. */
  what?: keyof typeof WHAT
}) {
  const words = WHAT[what]
  const [state, formAction, pending] = useActionState(words.action, initialState)
  const hydrated = useHydrated()

  if (check.state === 'unavailable') {
    return (
      <div role="note" data-testid="recipient-unavailable" className={`${amber} mt-6`}>
        <p>
          <strong>This {words.thing} cannot be sent.</strong>{' '}
          {check.reason === 'removed'
            ? `${brokerName} is no longer in the registry, so there is no checked address to send it to.`
            : check.reason === 'unverified'
              ? `${brokerName}’s entry in the registry is no longer verified: its contact details have not been checked against the company’s own site.`
              : `${brokerName}’s entry in the registry no longer gives ${withArticle(CHANNEL_THINGS[channel] ?? 'way to reach it')}.`}{' '}
          {words.discard}
        </p>
      </div>
    )
  }

  return (
    <form action={formAction} method="post" role="note" data-testid="recipient-changed" className={`${amber} mt-6`}>
      <input type="hidden" name="id" value={id} />
      <p>
        <strong>
          The registry now gives a different {check.what} for {brokerName}.
        </strong>{' '}
        This {words.thing} was prepared with the earlier one.
      </p>
      <dl className="mt-3 space-y-2">
        <div>
          <dt className="font-medium">This {words.thing} has</dt>
          <dd data-testid="recipient-stored" className="break-all whitespace-pre-line">
            {check.stored}
          </dd>
        </div>
        <div>
          <dt className="font-medium">The registry has</dt>
          <dd data-testid="recipient-current" className="break-all whitespace-pre-line">
            {check.current}
          </dd>
        </div>
      </dl>
      <Button type="submit" variant="outline" className="mt-3" disabled={pending || !hydrated}>
        {pending ? 'Updating…' : 'Use the current details'}
      </Button>
      <p role="status" aria-live="polite" className="mt-2 text-sm empty:hidden">
        {!pending ? state.note : ''}
      </p>
      <p role="alert" aria-live="assertive" className="text-destructive mt-2 text-sm empty:hidden">
        {!pending ? state.error : ''}
      </p>
      <PersonField answers={[pending ? null : state]} />
    </form>
  )
}
