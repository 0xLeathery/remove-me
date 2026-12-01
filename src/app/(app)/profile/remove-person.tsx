'use client'

import { useActionState, useEffect, useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { noteDocumentLeaving } from '@/components/vault/browser-state'
import { removePersonAction, type PeopleState } from '../people/actions'

const initialState: PeopleState = {}

/**
 * The form that removes the person this profile page shows, who is the
 * active person of the session. It carries no ID: the server removes
 * whoever the session works on, and only when the name typed is theirs.
 *
 * The button here follows what is typed, as a help. The check that counts
 * is the server's.
 */
export function RemovePerson({ firstName }: { firstName: string }) {
  const [state, formAction, pending] = useActionState(removePersonAction, initialState)
  const [typed, setTyped] = useState('')
  const plain = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase('en')
  const matches = plain(typed).length > 0 && plain(typed) === plain(firstName)

  useEffect(() => {
    if (state.done) {
      // A full page load, so nothing of the removed person stays in the
      // browser's memory or in the router's cache.
      noteDocumentLeaving()
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full page load, see above
      window.location.assign('/dashboard')
    }
  }, [state.done])

  return (
    <form action={formAction} method="post" className="mt-4 max-w-md">
      {/* Off until the page's scripts have loaded: the box is filled in by script, and the button follows it. */}
      <ScriptFields label="Confirm who is to be removed" className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="remove-first-name">Type “{firstName}” to confirm</Label>
          <Input
            id="remove-first-name"
            name="firstName"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <Button type="submit" variant="destructive" disabled={!matches || pending || state.done}>
          {pending || state.done ? 'Removing…' : `Remove ${firstName}`}
        </Button>
        <p role="alert" aria-live="assertive" data-testid="remove-person-error" className="text-destructive min-h-5 text-sm">
          {state.error}
        </p>
      </ScriptFields>
    </form>
  )
}
