'use client'

import { useActionState, useState } from 'react'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { useHydrated } from '@/lib/use-hydrated'
import { discardComplaintAction, type LetterState } from '../../actions'

const initialState: LetterState = {}

/**
 * Throws away a complaint that has not been sent, after asking once. The
 * request and its history stay, and another complaint can be prepared.
 */
export function DiscardComplaint({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(discardComplaintAction, initialState)
  const [asking, setAsking] = useState(false)
  const hydrated = useHydrated()

  return (
    <form action={formAction} method="post" className="mt-8 border-t pt-6">
      <input type="hidden" name="id" value={id} />
      {asking ? (
        <div role="group" aria-labelledby="discard-complaint-question" className="space-y-3">
          <p id="discard-complaint-question" className="text-sm">
            Discard this complaint? Only the complaint goes: the request and its history stay, and
            you can prepare another. Nothing was sent, so there is nothing to take back.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? 'Discarding…' : 'Yes, discard it'}
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setAsking(false)}>
              Keep the complaint
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" disabled={!hydrated} onClick={() => setAsking(true)}>
          Discard this complaint
        </Button>
      )}
      <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
        {!pending ? state.error : ''}
      </p>
      <PersonField answers={[pending ? null : state]} />
    </form>
  )
}
