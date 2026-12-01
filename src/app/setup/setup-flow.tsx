'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { setupAction, type SetupState } from './actions'

interface SetupFlowProps {
  /** True when a vault already exists (including just after this form created it). */
  alreadySetUp: boolean
  minLength: number
}

const initialState: SetupState = {}

/**
 * Step 1: choose a passphrase. Step 2: the recovery key, shown once.
 *
 * The recovery key is held only in this component's memory. It is never
 * written to storage, and leaving the screen is a full page load so that
 * nothing keeps it afterwards.
 */
export function SetupFlow({ alreadySetUp, minLength }: SetupFlowProps) {
  const [state, formAction, pending] = useActionState(setupAction, initialState)
  const [saved, setSaved] = useState(false)

  if (state.recoveryKey) {
    return (
      <section aria-labelledby="recovery-heading">
        <h1 id="recovery-heading" className="text-2xl font-bold tracking-tight">
          Save your recovery key
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          If you forget your passphrase, this key is the only other way in. Write it down or put it
          in a password manager now. It will not be shown again, and it cannot be recovered.
        </p>

        <code
          data-testid="recovery-key"
          className="bg-muted mt-6 block rounded-lg border p-4 text-center font-mono text-base break-all select-all"
        >
          {state.recoveryKey}
        </code>

        <div className="mt-6 flex items-start gap-3">
          <input
            id="saved"
            type="checkbox"
            className="mt-0.5 size-4"
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
          />
          <Label htmlFor="saved" className="leading-snug">
            I have saved my recovery key
          </Label>
        </div>

        <Button
          type="button"
          className="mt-6 w-full"
          disabled={!saved}
          onClick={() => {
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full page load so the recovery key leaves memory
            window.location.assign('/dashboard')
          }}
        >
          Continue
        </Button>
      </section>
    )
  }

  if (alreadySetUp) {
    return (
      <section aria-labelledby="exists-heading">
        <h1 id="exists-heading" className="text-2xl font-bold tracking-tight">
          Already set up
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          This install already has a vault. A recovery key is shown only once, when the vault is
          created.
        </p>
        <Button asChild className="mt-6 w-full">
          <Link href="/" prefetch={false}>
            Continue
          </Link>
        </Button>
      </section>
    )
  }

  return (
    <section aria-labelledby="setup-heading">
      <h1 id="setup-heading" className="text-2xl font-bold tracking-tight">
        Choose a passphrase
      </h1>
      <p className="text-muted-foreground mt-2 text-sm">
        Everything you store here is encrypted with this passphrase, on this machine. Nobody can
        reset it for you.
      </p>

      <form action={formAction} className="mt-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="passphrase">Passphrase</Label>
          <Input
            id="passphrase"
            name="passphrase"
            type="password"
            autoComplete="new-password"
            required
            autoFocus
            aria-describedby="passphrase-hint"
            aria-invalid={state.error ? true : undefined}
          />
          <p id="passphrase-hint" className="text-muted-foreground text-xs">
            At least {minLength} characters. Several unrelated words work well.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirmation">Type it again</Label>
          <Input
            id="confirmation"
            name="confirmation"
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={state.error ? true : undefined}
          />
        </div>

        <p role="alert" aria-live="assertive" className="text-destructive min-h-5 text-sm">
          {state.error}
        </p>

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? 'Creating the vault…' : 'Create vault'}
        </Button>
      </form>
    </section>
  )
}
