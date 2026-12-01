'use server'

import { revalidatePath } from 'next/cache'
import { deleteDatabaseFiles } from '@/lib/db'
import {
  WeakPassphraseError,
  changePassphrase,
  lock,
  lockVault,
  passphraseProblem,
  replaceRecoveryKey,
  requireUnlockedForAction,
  type RekeyFailure,
} from '@/lib/vault'
import { PASSPHRASE_PROBLEMS } from '@/lib/vault/passphrase-messages'
import { DELETE_PHRASE } from './constants'

const REKEY_MESSAGES: Record<RekeyFailure, string> = {
  no_vault: 'The vault has not been set up yet.',
  wrong_passphrase: 'That passphrase is not right. Nothing was changed.',
  changed_meanwhile: 'The vault was changed from somewhere else at the same moment. Nothing was changed here; try again.',
}

export interface PassphraseState {
  done?: boolean
  error?: string
}

/**
 * "Change passphrase": checks the current passphrase, then wraps the data
 * key again under the new one. Nothing else in the vault changes: the
 * recovery key still works and this browser stays unlocked. The old
 * passphrase stops working at once.
 *
 * Form fields: `current`, `passphrase`, `confirmation`.
 */
export async function changePassphraseAction(_previous: PassphraseState, formData: FormData): Promise<PassphraseState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const current = formData.get('current')
  const passphrase = formData.get('passphrase')
  const confirmation = formData.get('confirmation')
  if (typeof current !== 'string' || current.length === 0) return { error: 'Enter your current passphrase.' }
  if (typeof passphrase !== 'string' || typeof confirmation !== 'string') {
    return { error: 'Enter the new passphrase and type it again.' }
  }

  // The rules of setup, checked before anything is derived.
  const problem = passphraseProblem(passphrase)
  if (problem) return { error: PASSPHRASE_PROBLEMS[problem] }
  if (passphrase !== confirmation) return { error: 'The two passphrases do not match.' }

  try {
    const result = await changePassphrase(current, passphrase)
    if (result.ok) return { done: true }
    if (result.reason === 'unchanged') return { error: 'The new passphrase is the same as the current one.' }
    return {
      error:
        result.reason === 'wrong_passphrase'
          ? 'The current passphrase is not right. Nothing was changed.'
          : REKEY_MESSAGES[result.reason],
    }
  } catch (error) {
    if (error instanceof WeakPassphraseError) return { error: PASSPHRASE_PROBLEMS[error.problem] }
    throw error
  }
}

export interface RecoveryKeyState {
  /** Present once, in the answer to the successful call. Never stored. */
  recoveryKey?: string
  error?: string
}

/**
 * "Make a new recovery key": checks the passphrase, replaces the recovery
 * key's copy of the data key and gives the new key back, once. The old
 * recovery key stops working at once. Until the person confirms that the
 * new one is saved (`confirmRecoveryKeyAction`), the app keeps saying so.
 *
 * Form fields: `passphrase`.
 */
export async function replaceRecoveryKeyAction(_previous: RecoveryKeyState, formData: FormData): Promise<RecoveryKeyState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const passphrase = formData.get('passphrase')
  if (typeof passphrase !== 'string' || passphrase.length === 0) return { error: 'Enter your passphrase.' }

  const result = await replaceRecoveryKey(passphrase)
  if (!result.ok) return { error: REKEY_MESSAGES[result.reason] }

  // The warning in the app's frame follows the vault.
  revalidatePath('/', 'layout')
  return { recoveryKey: result.recoveryKey }
}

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
