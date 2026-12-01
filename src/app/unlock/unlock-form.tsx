'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { unlockAction, type UnlockState } from './actions'

const initialState: UnlockState = {}

type Mode = 'passphrase' | 'recovery'

interface UnlockFormProps {
  /** True straight after a backup was restored: says which passphrase opens it. */
  restored?: boolean
}

export function UnlockForm({ restored = false }: UnlockFormProps) {
  const [state, formAction, pending] = useActionState(unlockAction, initialState)
  const [mode, setMode] = useState<Mode>('passphrase')

  return (
    <section aria-labelledby="unlock-heading">
      <h1 id="unlock-heading" className="text-2xl font-bold tracking-tight">
        Unlock
      </h1>
      <p className="text-muted-foreground mt-2 text-sm">
        {mode === 'passphrase'
          ? 'Enter your passphrase to open the vault.'
          : 'Enter your recovery key: the one you saved when you set up the vault, or the newest one if you have made another since.'}
      </p>

      {restored && (
        <p role="note" data-testid="restored-notice" className="mt-4 rounded-lg border p-4 text-sm">
          <strong>The backup was restored.</strong> The vault is locked. It opens with the passphrase,
          or the recovery key, it had when the backup was made.
        </p>
      )}

      <form action={formAction} className="mt-6 space-y-4">
        <input type="hidden" name="mode" value={mode} />

        <div className="space-y-2">
          <Label htmlFor="secret">{mode === 'passphrase' ? 'Passphrase' : 'Recovery key'}</Label>
          {mode === 'passphrase' ? (
            <Input
              key="passphrase"
              id="secret"
              name="secret"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              aria-invalid={state.error ? true : undefined}
            />
          ) : (
            <Input
              key="recovery"
              id="secret"
              name="secret"
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              required
              autoFocus
              className="font-mono"
              aria-invalid={state.error ? true : undefined}
            />
          )}
        </div>

        <p role="alert" aria-live="assertive" className="text-destructive min-h-5 text-sm">
          {state.error}
        </p>

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? 'Unlocking…' : 'Unlock'}
        </Button>
      </form>

      <Button
        type="button"
        variant="link"
        className="mt-4 px-0"
        onClick={() => setMode(mode === 'passphrase' ? 'recovery' : 'passphrase')}
      >
        {mode === 'passphrase' ? 'Use your recovery key instead' : 'Use your passphrase instead'}
      </Button>
    </section>
  )
}
