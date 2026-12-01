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
 */
export function ChangePassphrase({ minLength }: { minLength: number }) {
  const [state, formAction, pending] = useActionState(changePassphraseAction, initialState)

  return (
    <form action={formAction} className="mt-4 max-w-md space-y-4">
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
