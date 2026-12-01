'use server'

import { lock } from '@/lib/vault'

/**
 * Locks the vault. `lock()` checks the session itself: only the browser that
 * holds the session can clear the key.
 */
export async function lockAction(): Promise<void> {
  await lock()
}
