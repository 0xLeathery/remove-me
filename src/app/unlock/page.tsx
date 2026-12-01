import { redirect } from 'next/navigation'
import { VaultShell } from '@/components/vault/vault-shell'
import { getVaultStatus } from '@/lib/vault'
import { UnlockForm } from './unlock-form'

export const metadata = { title: 'Unlock | remove-me' }

export default async function UnlockPage() {
  const status = await getVaultStatus()
  if (status === 'uninitialised') redirect('/setup')
  if (status === 'unlocked') redirect('/dashboard')

  return (
    <VaultShell>
      <UnlockForm />
    </VaultShell>
  )
}
