'use client'

import { useActionState, useState, useTransition } from 'react'
import { confirmRecoveryKeyAction } from '@/app/setup/actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { replaceRecoveryKeyAction, type RecoveryKeyState } from './actions'

const initialState: RecoveryKeyState = {}

/**
 * "Make a new recovery key": asks for the passphrase, then shows the new
 * key once, with the same "I have saved it" step as setup.
 *
 * The key is held only in this component's memory. It is never written to
 * storage, and leaving this step is a full page load so that nothing keeps
 * it afterwards. If the person leaves without confirming, the vault still
 * records that the key was never confirmed, and the app says so.
 */
export function NewRecoveryKey() {
  const [state, formAction, pending] = useActionState(replaceRecoveryKeyAction, initialState)
  const [saved, setSaved] = useState(false)
  const [working, startTransition] = useTransition()
  const [problem, setProblem] = useState<string>()

  const confirmAndFinish = () => {
    startTransition(async () => {
      const result = await confirmRecoveryKeyAction()
      if (result.ok) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full page load, see above
        window.location.assign('/settings')
      } else {
        setProblem(result.error)
      }
    })
  }

  if (state.recoveryKey) {
    return (
      <div className="mt-4 max-w-md">
        <p className="text-sm">
          <strong>This is your new recovery key.</strong> The old one no longer works. Write the new
          one down or put it in a password manager now. It will not be shown again, and it cannot be
          recovered.
        </p>

        <code
          data-testid="recovery-key"
          className="bg-muted mt-4 block rounded-lg border p-4 text-center font-mono text-base break-all select-all"
        >
          {state.recoveryKey}
        </code>

        <div className="mt-4 flex items-start gap-3">
          <input
            id="new-key-saved"
            type="checkbox"
            className="mt-0.5 size-4"
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
          />
          <Label htmlFor="new-key-saved" className="leading-snug">
            I have saved my recovery key
          </Label>
        </div>

        <p role="alert" aria-live="assertive" className="text-destructive mt-4 min-h-5 text-sm">
          {problem}
        </p>

        <Button type="button" className="mt-2" disabled={!saved || working} onClick={confirmAndFinish}>
          Done
        </Button>
      </div>
    )
  }

  return (
    <form action={formAction} className="mt-4 max-w-md space-y-4">
      <div className="space-y-2">
        <Label htmlFor="recovery-passphrase">Passphrase</Label>
        <Input
          id="recovery-passphrase"
          name="passphrase"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={state.error ? true : undefined}
        />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? 'Making a new key…' : 'Make a new recovery key'}
      </Button>
      <p role="alert" aria-live="assertive" className="text-destructive min-h-5 text-sm">
        {!pending ? state.error : ''}
      </p>
    </form>
  )
}
