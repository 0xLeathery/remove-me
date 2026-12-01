import type { Profile } from '@/types/profile'
import { STORAGE_UNAVAILABLE } from './storage-unavailable'

interface LoadProfileResult {
  profile: Profile | null
  error?: string
}

/**
 * Loads the decrypted profile.
 * Not implemented until the local vault exists; see storage-unavailable.ts.
 */
export async function loadProfile(): Promise<LoadProfileResult> {
  return { profile: null, error: STORAGE_UNAVAILABLE }
}
