'use client'

import { useActionState } from 'react'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { useHydrated } from '@/lib/use-hydrated'
import { discardComplaintAction, type LetterState } from '../../actions'

const initialState: LetterState = {}

/**
 * Shown above a complaint that a later reply has put out of date: one that
 * says no response came, once a reply from the organisation has been
 * recorded, or one that answers a reply, once a later reply has been. The
 * server refuses to record it as sent; this says why, and offers the way
 * on: discard it, and prepare a new one from the request's page, which
 * then asks why the latest reply does not resolve the request.
 */
export function StaleComplaint({
  id,
  brokerName,
  basis,
  reply,
  repliedOn,
}: {
  id: string
  brokerName: string
  /** What the complaint says: that no response came, or that an earlier response did not resolve the request. */
  basis: 'no_response' | 'unsatisfactory'
  /** The reply as the timeline words it, for example "They acknowledged it". */
  reply: string
  /** The day the person gave for the reply, written out. */
  repliedOn: string
}) {
  const [state, formAction, pending] = useActionState(discardComplaintAction, initialState)
  const hydrated = useHydrated()

  return (
    <form
      action={formAction}
      method="post"
      role="note"
      data-testid="complaint-stale"
      className="mt-6 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
    >
      <input type="hidden" name="id" value={id} />
      <p>
        <strong>A reply was recorded after this complaint was written.</strong> You recorded “{reply}”,
        dated {repliedOn}.{' '}
        {basis === 'no_response'
          ? `This complaint still says that no response came from ${brokerName}, so it can no longer be recorded as sent.`
          : `This complaint answers an earlier reply from ${brokerName} and gives that reply’s date, so it can no longer be recorded as sent.`}
      </p>
      <p className="mt-2">
        Discard it and prepare a new one. The new complaint asks you why their latest reply does not
        resolve your request, and says so. Any changes you made to this one go with it: copy them first if
        you want to keep them. Nothing was sent, so there is nothing to take back.
      </p>
      <Button type="submit" variant="outline" className="mt-3" disabled={pending || !hydrated}>
        {pending ? 'Discarding…' : 'Discard it and prepare a new one'}
      </Button>
      <p role="alert" aria-live="assertive" className="text-destructive mt-2 text-sm empty:hidden">
        {!pending ? state.error : ''}
      </p>
      <PersonField answers={[pending ? null : state]} />
    </form>
  )
}
