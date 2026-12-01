import type { WizardData } from '@/types/profile'
import { STORAGE_UNAVAILABLE } from './storage-unavailable'

interface SaveProfileResult {
  success: boolean
  error?: string
}

/**
 * Saves the onboarding wizard data as the user's profile.
 * Not implemented until the local vault exists; see storage-unavailable.ts.
 */
export async function saveProfile(data: WizardData): Promise<SaveProfileResult> {
  void data
  return { success: false, error: STORAGE_UNAVAILABLE }
}
