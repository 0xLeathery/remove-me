'use client'

import { useActionState, useState, useTransition } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { confirmRecoveryKeyAction, restartSetupAction, setupAction, type SetupState } from './actions'
import { RestoreBackup } from './restore-backup'

/**
 * What the server found when it rendered the page:
 * - `new`: no vault yet (a passphrase can be chosen, or a backup restored);
 * - `key-not-saved`: this browser's vault was created, but nobody confirmed
 *   that its recovery key was saved (the page was reloaded at that step);
 * - `exists`: a vault exists and there is nothing to do here.
 */
export type SetupView = 'new' | 'key-not-saved' | 'exists'

interface SetupFlowProps {
  view: SetupView
  /** True when the vault may be deleted from the `key-not-saved` screen: it holds no profile yet. */
  canStartAgain: boolean
  minLength: number
}

const initialState: SetupState = {}

function leaveFor(path: '/dashboard' | '/setup') {
  // A full page load, so nothing shown on this screen stays in memory.
  window.location.assign(path)
}

/**
 * Step 1: choose a passphrase. Step 2: the recovery key, shown once.
 *
 * The recovery key is held only in this component's memory. It is never
 * written to storage, and leaving the screen is a full page load so that
 * nothing keeps it afterwards.
 */
export function SetupFlow({ view, canStartAgain, minLength }: SetupFlowProps) {
  const [state, formAction, pending] = useActionState(setupAction, initialState)
  const [saved, setSaved] = useState(false)
  const [working, startTransition] = useTransition()
  const [problem, setProblem] = useState<string>()

  // Records that the key is saved, then goes on to the app.
  const confirmAndContinue = () => {
    startTransition(async () => {
      const result = await confirmRecoveryKeyAction()
      if (result.ok) leaveFor('/dashboard')
      else setProblem(result.error)
    })
  }

  const startAgain = () => {
    startTransition(async () => {
      const result = await restartSetupAction()
      if (result.done) leaveFor('/setup')
      else setProblem(result.error)
    })
  }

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

        <p role="alert" aria-live="assertive" className="text-destructive mt-4 min-h-5 text-sm">
          {problem}
        </p>

        <Button type="button" className="mt-2 w-full" disabled={!saved || working} onClick={confirmAndContinue}>
          Continue
        </Button>
      </section>
    )
  }

  if (view === 'key-not-saved') {
    return (
      <section aria-labelledby="not-saved-heading">
        <h1 id="not-saved-heading" className="text-2xl font-bold tracking-tight">
          Your recovery key was not saved
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          The recovery key was shown once, and this page was left or reloaded before you confirmed
          that you had saved it. It cannot be shown again. Your passphrase still opens this vault,
          but if you forget it there will be no other way in.
        </p>

        {canStartAgain ? (
          <>
            <p className="mt-4 text-sm">
              The vault is still empty, so the simplest fix is to delete it and set up again. You
              will choose a passphrase and get a new recovery key.
            </p>
            <Button type="button" className="mt-6 w-full" disabled={working} onClick={startAgain}>
              Delete this vault and start again
            </Button>
          </>
        ) : (
          <p className="mt-4 text-sm">
            This vault already holds a profile, so it cannot be replaced from here. Make a new
            recovery key in{' '}
            <Link href="/settings#recovery-key" prefetch={false} className="underline underline-offset-4">
              Settings
            </Link>{' '}
            instead.
          </p>
        )}

        <Button
          type="button"
          variant="outline"
          className="mt-3 w-full"
          disabled={working}
          onClick={confirmAndContinue}
        >
          Keep this vault
        </Button>
        <p className="text-muted-foreground mt-2 text-xs">
          Keep it only if you did write the key down, or if you accept relying on the passphrase
          alone.
        </p>

        <p role="alert" aria-live="assertive" className="text-destructive mt-4 min-h-5 text-sm">
          {problem}
        </p>
      </section>
    )
  }

  if (view === 'exists') {
    return (
      <section aria-labelledby="exists-heading">
        <h1 id="exists-heading" className="text-2xl font-bold tracking-tight">
          Already set up
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          This install already has a vault. A recovery key is shown only once, when it is made. To
          replace it, unlock the vault and use Settings.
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

      <RestoreBackup />
    </section>
  )
}
