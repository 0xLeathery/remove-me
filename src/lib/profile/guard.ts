import 'server-only'
import { redirect } from 'next/navigation'
import { getFirstProfile, type Profile } from '@/lib/db/repositories/profiles'
import type { UnlockedVault } from '@/lib/vault'

/**
 * For pages that are no use without a profile: returns it, or sends the
 * person to the onboarding wizard when none has been saved yet.
 *
 *   const vault = await requireUnlocked()
 *   const profile = await requireProfile(vault)
 */
export async function requireProfile(vault: UnlockedVault): Promise<Profile> {
  const profile = await getFirstProfile(vault)
  if (!profile) redirect('/onboarding')
  return profile
}
