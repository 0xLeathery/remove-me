'use client'

import { useActionState, useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { removePersonAction, type PeopleState } from '../people/actions'

const initialState: PeopleState = {}

/**
 * The form that removes the person this profile page shows, who is the
 * active person of the session. It carries no ID: the server removes
 * whoever the session works on, and only when the name typed is theirs.
 *
 * The button comes on once something is typed. Whether it is the right
 * name is decided on the server, against the name in the vault; a wrong
 * one is answered with a message and removes nobody. When the person is
 * removed the server marks every page to be read afresh and shows the
 * dashboard of the first person who is left.
 */
export function RemovePerson({ firstName }: { firstName: string }) {
  const [state, formAction, pending] = useActionState(removePersonAction, initialState)
  const [typed, setTyped] = useState('')
  const something = typed.trim().length > 0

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
        <Button type="submit" variant="destructive" disabled={!something || pending}>
          {pending ? 'Removing…' : `Remove ${firstName}`}
        </Button>
        <p role="alert" aria-live="assertive" data-testid="remove-person-error" className="text-destructive min-h-5 text-sm">
          {state.error}
        </p>
        <PersonField answers={[pending ? null : state]} />
      </ScriptFields>
    </form>
  )
}
