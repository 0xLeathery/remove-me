import { VaultShell } from '@/components/vault/vault-shell'
import { profileExists } from '@/lib/db/repositories/profiles'
import { PASSPHRASE_MIN_LENGTH, getVaultStatus, recoveryKeyPending } from '@/lib/vault'
import { SetupFlow, type SetupView } from './setup-flow'

export const metadata = { title: 'Set up | remove-me' }

export default async function SetupPage() {
  // No redirect when a vault exists: this page re-renders right after the
  // setup action succeeds, while the recovery key is still on screen.
  const status = await getVaultStatus()

  // A vault whose recovery key was shown but never confirmed as saved: the
  // page was reloaded (or left and reopened) at that step. Only the browser
  // that holds the session is told, and only it is offered a way out.
  const keyNotSaved = status === 'unlocked' && recoveryKeyPending()
  const view: SetupView = status === 'uninitialised' ? 'new' : keyNotSaved ? 'key-not-saved' : 'exists'

  return (
    <VaultShell>
      <SetupFlow
        view={view}
        canStartAgain={keyNotSaved && !profileExists()}
        minLength={PASSPHRASE_MIN_LENGTH}
      />
    </VaultShell>
  )
}
