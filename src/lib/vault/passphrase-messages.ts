/**
 * What to say when a new passphrase cannot be used. One wording for setup
 * and for "Change passphrase".
 */
import { PASSPHRASE_MAX_LENGTH, PASSPHRASE_MIN_LENGTH, type PassphraseProblem } from './core'

export const PASSPHRASE_PROBLEMS: Record<PassphraseProblem, string> = {
  blank: 'A passphrase cannot be only spaces.',
  too_short: `Use at least ${PASSPHRASE_MIN_LENGTH} characters.`,
  too_long: `Use at most ${PASSPHRASE_MAX_LENGTH} characters.`,
}
