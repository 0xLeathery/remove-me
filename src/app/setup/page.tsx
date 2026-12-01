import { VaultShell } from '@/components/vault/vault-shell'
import { PASSPHRASE_MIN_LENGTH, getVaultStatus } from '@/lib/vault'
import { SetupFlow } from './setup-flow'

export const metadata = { title: 'Set up | remove-me' }

export default async function SetupPage() {
  // No redirect when a vault exists: this page re-renders right after the
  // setup action succeeds, while the recovery key is still on screen.
  const status = await getVaultStatus()

  return (
    <VaultShell>
      <SetupFlow alreadySetUp={status !== 'uninitialised'} minLength={PASSPHRASE_MIN_LENGTH} />
    </VaultShell>
  )
}
