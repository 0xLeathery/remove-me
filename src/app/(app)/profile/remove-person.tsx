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
 * whoever the session works on, and only when the name typed is theirs
 * and the vault's secret, typed again here, opens the vault.
 *
 * Which secret: the passphrase, or, for a session that was unlocked with
 * the recovery key, the recovery key (`withRecoveryKey`; the server decides
 * the same way, by the session, whatever the form sends). An unlocked
 * session left unattended is then not enough to remove someone.
 *
 * The button comes on once a name is typed. Whether the name and the
 * secret are right is decided on the server; a wrong one is answered with
 * a message and removes nobody. The secret's box is the browser's own
 * (never held in the page's state) and is emptied after every answer.
 * When the person is removed the server marks every page to be read afresh
 * and shows the dashboard of the first person who is left.
 */
export function RemovePerson({ firstName, withRecoveryKey }: { firstName: string; withRecoveryKey: boolean }) {
  const [state, formAction, pending] = useActionState(removePersonAction, initialState)
  const [typed, setTyped] = useState('')
  const something = typed.trim().length > 0

  return (
    <form action={formAction} method="post" className="mt-4 max-w-md">
      {/* Off until the page's scripts have loaded: the name's box is filled in by script, and the button follows it. */}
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
        {withRecoveryKey ? (
          <div className="space-y-2">
            <Label htmlFor="remove-recovery-key">Recovery key</Label>
            <Input
              id="remove-recovery-key"
              name="recoveryKey"
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              required
              className="font-mono"
              aria-describedby="remove-secret-hint"
            />
            <p id="remove-secret-hint" data-testid="remove-secret-asked" className="text-muted-foreground text-xs">
              Removing a person asks for the vault’s secret again. You unlocked with your recovery
              key, so that is what is asked for.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="remove-passphrase">Passphrase</Label>
            <Input
              id="remove-passphrase"
              name="passphrase"
              type="password"
              autoComplete="current-password"
              required
              aria-describedby="remove-secret-hint"
            />
            <p id="remove-secret-hint" data-testid="remove-secret-asked" className="text-muted-foreground text-xs">
              Removing a person asks for the vault’s passphrase again, so that an unlocked screen
              left open is not enough to do it.
            </p>
          </div>
        )}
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
