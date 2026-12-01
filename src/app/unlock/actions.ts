'use server'

import { redirect } from 'next/navigation'
import { unlock } from '@/lib/vault'

export interface UnlockState {
  error?: string
}

// One message for every failure, so the response never says which part was wrong.
const FAILED = 'That did not unlock the vault. Check it and try again.'

/**
 * Unlocks with the passphrase or the recovery key. Runs without
 * `requireUnlocked()` by design: it is the way in.
 */
export async function unlockAction(_previous: UnlockState, formData: FormData): Promise<UnlockState> {
  const secret = formData.get('secret')
  const mode = formData.get('mode')
  if (typeof secret !== 'string' || secret.length === 0) return { error: FAILED }

  const unlocked = await unlock(
    mode === 'recovery' ? { recoveryKey: secret } : { passphrase: secret }
  )
  if (!unlocked) return { error: FAILED }

  redirect('/dashboard')
}
