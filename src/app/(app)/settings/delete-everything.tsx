'use client'

import { useActionState, useEffect, useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { deleteEverythingAction, type DeleteState } from './actions'
import { DELETE_PHRASE } from './constants'

const initialState: DeleteState = {}

export function DeleteEverything() {
  const [state, formAction, pending] = useActionState(deleteEverythingAction, initialState)
  const [typed, setTyped] = useState('')
  const matches = typed.trim().toLowerCase() === DELETE_PHRASE

  useEffect(() => {
    if (state.done) {
      // A full page load, so nothing from the deleted vault stays in the
      // browser's memory or in the router's cache.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full page load, see above
      window.location.assign('/setup')
    }
  }, [state.done])

  return (
    <form action={formAction} method="post" className="mt-4 max-w-md">
      {/* Off until the page's scripts have loaded: the box is filled in by script, and the button follows it. */}
      <ScriptFields label="Confirm that everything is to be deleted" className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="confirmation">Type “{DELETE_PHRASE}” to confirm</Label>
          <Input
            id="confirmation"
            name="confirmation"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <Button type="submit" variant="destructive" disabled={!matches || pending || state.done}>
          {pending || state.done ? 'Deleting…' : 'Delete everything'}
        </Button>
        <p role="alert" aria-live="assertive" className="text-destructive min-h-5 text-sm">
          {state.error}
        </p>
      </ScriptFields>
    </form>
  )
}
