'use server'

import {
  PASSPHRASE_MAX_LENGTH,
  PASSPHRASE_MIN_LENGTH,
  VaultExistsError,
  WeakPassphraseError,
  passphraseProblem,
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
