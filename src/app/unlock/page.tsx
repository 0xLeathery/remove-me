import { redirect } from 'next/navigation'
import { VaultShell } from '@/components/vault/vault-shell'
import { getVaultStatus } from '@/lib/vault'
import { UnlockForm } from './unlock-form'

export const metadata = { title: 'Unlock | remove-me' }

export default async function UnlockPage({ searchParams }: { searchParams: Promise<{ restored?: string }> }) {
  const status = await getVaultStatus()
  if (status === 'uninitialised') redirect('/setup')
  if (status === 'unlocked') redirect('/dashboard')

  // Set by the setup page after a restore. It says nothing about the person.
  const { restored } = await searchParams

  return (
    <VaultShell>
      <UnlockForm restored={restored === '1'} />
    </VaultShell>
  )
}
