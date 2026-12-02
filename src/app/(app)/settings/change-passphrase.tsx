'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { changePassphraseAction, type PassphraseState } from './actions'

const initialState: PassphraseState = {}

/**
 * "Change passphrase": the current one, and the new one twice. The boxes
 * are emptied after every attempt, so no passphrase stays on the page.
 *
 * In a session that was unlocked with the recovery key (`withRecoveryKey`,
 * decided by the server from its own memory of the session) the person has
 * most likely forgotten the passphrase: the form then asks for the
 * recovery key again in place of the current passphrase. The server makes
 * the same choice itself when the form arrives.
 *
 * The browser holds these boxes, not a script, so they need no
 * `ScriptFields`.
 */
export function ChangePassphrase({ minLength, withRecoveryKey }: { minLength: number; withRecoveryKey: boolean }) {
  const [state, formAction, pending] = useActionState(changePassphraseAction, initialState)

  return (
    <form action={formAction} method="post" className="mt-4 max-w-md space-y-4">
      {withRecoveryKey ? (
        <div className="space-y-2">
          <Label htmlFor="change-recovery-key">Recovery key</Label>
          <Input
            id="change-recovery-key"
            name="recoveryKey"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            required
            className="font-mono"
            aria-describedby="change-recovery-key-hint"
            aria-invalid={state.error ? true : undefined}
          />
          <p id="change-recovery-key-hint" data-testid="recovery-key-asked" className="text-muted-foreground text-xs">
            You unlocked with your recovery key, so the current passphrase is not asked for. Enter the
            recovery key again to set a new passphrase. The recovery key itself stays the same.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="current-passphrase">Current passphrase</Label>
          <Input
            id="current-passphrase"
            name="current"
            type="password"
            autoComplete="current-password"
            required
            aria-invalid={state.error ? true : undefined}
          />
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="new-passphrase">New passphrase</Label>
        <Input
          id="new-passphrase"
          name="passphrase"
          type="password"
          autoComplete="new-password"
          required
          aria-describedby="new-passphrase-hint"
          aria-invalid={state.error ? true : undefined}
        />
        <p id="new-passphrase-hint" className="text-muted-foreground text-xs">
          At least {minLength} characters. Several unrelated words work well.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="new-passphrase-again">Type the new passphrase again</Label>
        <Input
          id="new-passphrase-again"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={state.error ? true : undefined}
        />
      </div>

      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? 'Changing…' : 'Change passphrase'}
      </Button>
      <p role="status" aria-live="polite" data-testid="passphrase-changed" className="text-sm empty:hidden">
        {!pending && state.done
          ? 'Passphrase changed. The old one no longer opens this vault. Your recovery key is the same as before.'
          : ''}
      </p>
      <p role="alert" aria-live="assertive" className="text-destructive min-h-5 text-sm">
        {!pending ? state.error : ''}
      </p>
    </form>
  )
}
