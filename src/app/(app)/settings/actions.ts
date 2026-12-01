'use server'

import { deleteDatabaseFiles } from '@/lib/db'
import { lock, lockVault, requireUnlockedForAction } from '@/lib/vault'
import { DELETE_PHRASE } from './constants'

export interface DeleteState {
  done?: boolean
  error?: string
}

/**
 * "Delete everything": forgets the key, closes the database, deletes its
 * files and clears the session cookie. The key goes first, so that if
 * removing a file fails nothing is left unlocked in memory. The install is then as new, and the
 * next page is `/setup`. Only the browser holding the session can do this.
 */
export async function deleteEverythingAction(_previous: DeleteState, formData: FormData): Promise<DeleteState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const typed = formData.get('confirmation')
  if (typeof typed !== 'string' || typed.trim().toLowerCase() !== DELETE_PHRASE) {
    return { error: `Type “${DELETE_PHRASE}” to confirm.` }
  }

  lockVault()
  deleteDatabaseFiles()
  await lock() // clears the cookie

  return { done: true }
}
