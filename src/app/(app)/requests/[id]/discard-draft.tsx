'use client'

import { useActionState, useState } from 'react'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { useHydrated } from '@/lib/use-hydrated'
import { discardDraftAction, type LetterState } from '../actions'

const initialState: LetterState = {}

/**
 * Throws a draft away, after asking once. Only a draft has this: a request
 * that has been sent is a record and stays.
 */
export function DiscardDraft({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(discardDraftAction, initialState)
  const [asking, setAsking] = useState(false)
  const hydrated = useHydrated()

  return (
    <form action={formAction} method="post" className="mt-8 border-t pt-6">
      <input type="hidden" name="id" value={id} />
      {asking ? (
        <div role="group" aria-labelledby="discard-question" className="space-y-3">
          <p id="discard-question" className="text-sm">
            Discard this draft? It and its history are removed from this app. Nothing was sent, so
            there is nothing to take back.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? 'Discarding…' : 'Yes, discard it'}
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setAsking(false)}>
              Keep the draft
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" disabled={!hydrated} onClick={() => setAsking(true)}>
          Discard draft
        </Button>
      )}
      <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
        {!pending ? state.error : ''}
      </p>
      <PersonField answers={[pending ? null : state]} />
    </form>
  )
}
