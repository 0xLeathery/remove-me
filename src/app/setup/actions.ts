'use server'

import { deleteDatabaseFiles } from '@/lib/db'
import { profileExists } from '@/lib/db/repositories/profiles'
import {
  PASSPHRASE_MAX_LENGTH,
  PASSPHRASE_MIN_LENGTH,
  VaultExistsError,
  WeakPassphraseError,
  confirmRecoveryKey,
  lock,
  lockVault,
  passphraseProblem,
  recoveryKeyPending,
  requireUnlockedForAction,
  setUpVault,
  type PassphraseProblem,
} from '@/lib/vault'

export interface SetupState {
  error?: string
  /** Present once, in the response to the successful setup. Never stored. */
  recoveryKey?: string
}

const PROBLEMS: Record<PassphraseProblem, string> = {
  blank: 'A passphrase cannot be only spaces.',
  too_short: `Use at least ${PASSPHRASE_MIN_LENGTH} characters.`,
  too_long: `Use at most ${PASSPHRASE_MAX_LENGTH} characters.`,
}

/**
 * Creates the vault. This action and the unlock action are the only ones
 * that run without `requireUnlocked()`: there is nothing to unlock yet.
 * It refuses when a vault already exists.
 */
export async function setupAction(_previous: SetupState, formData: FormData): Promise<SetupState> {
  const passphrase = formData.get('passphrase')
  const confirmation = formData.get('confirmation')
  if (typeof passphrase !== 'string' || typeof confirmation !== 'string') {
    return { error: 'Enter a passphrase and confirm it.' }
  }

  // The same check the vault applies, so the message matches what it would refuse.
  const problem = passphraseProblem(passphrase)
  if (problem) return { error: PROBLEMS[problem] }
  if (passphrase !== confirmation) return { error: 'The two passphrases do not match.' }

  try {
    const { recoveryKey } = await setUpVault(passphrase)
    return { recoveryKey }
  } catch (error) {
    if (error instanceof VaultExistsError) {
      return { error: 'This vault has already been set up. Unlock it instead.' }
    }
    if (error instanceof WeakPassphraseError) return { error: PROBLEMS[error.problem] }
    throw error
  }
}

export type ConfirmState = { ok: true } | { ok: false; error: string }

/**
 * Records that the user has saved the recovery key (the tick box on the
 * recovery-key screen, or "Keep this vault" after a reload).
 */
export async function confirmRecoveryKeyAction(): Promise<ConfirmState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { ok: false, error: guard.error }

  confirmRecoveryKey()
  return { ok: true }
}

export interface RestartState {
  done?: boolean
  error?: string
}

/**
 * "Delete this vault and start again", offered when the setup page was
 * reloaded before the recovery key was confirmed as saved. Allowed only for
 * the browser that holds the session, only while that key is unconfirmed,
 * and only while the vault holds no profile: after that, deleting is the
 * typed confirmation in Settings.
 */
export async function restartSetupAction(): Promise<RestartState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  if (!recoveryKeyPending()) {
    return { error: 'This vault can only be deleted from Settings.' }
  }
  if (profileExists()) {
    return { error: 'This vault already holds a profile. It can only be deleted from Settings.' }
  }

  // The key first, then the files (as in "Delete everything").
  lockVault()
  deleteDatabaseFiles()
  await lock() // clears the cookie

  return { done: true }
}
