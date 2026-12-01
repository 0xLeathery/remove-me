import { redirect } from 'next/navigation'
import { getVaultStatus } from '@/lib/vault'

/** Sends the visitor to the right place for the vault's current state. */
export default async function Home() {
  const status = await getVaultStatus()
  if (status === 'uninitialised') redirect('/setup')
  if (status === 'locked') redirect('/unlock')
  redirect('/dashboard')
}
