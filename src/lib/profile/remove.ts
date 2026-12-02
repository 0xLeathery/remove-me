/**
 * Removing a person from the vault.
 *
 * It cannot be undone, so it is asked for twice over, and both answers are
 * checked here, on the server; what the browser says it compared is not
 * trusted:
 *
 * - by typing the person's first name, compared with the name in the vault;
 * - by giving the vault's passphrase again (or its recovery key), which
 *   must open the vault the way an unlock does (`secretOpensVault`). An
 *   unlocked session left unattended is then not enough to remove someone,
 *   and two people with the same first name cannot be mixed up by whoever
 *   holds the passphrase only by reading the page they are on. Nothing is
 *   removed unless it opens; the secret is not kept or logged.
 *
 * Only the person the handle is for can be removed, which for a page or an
 * action is the active person of the session: there is no "remove the
 * person with this ID".
 */
import 'server-only'
import { getProfileById, removeProfile } from '@/lib/db/repositories/profiles'
import { secretOpensVault } from '@/lib/vault'
import type { ProfileVault } from './scope'

/** The vault's passphrase or its recovery key, as typed for this removal. */
export type VaultSecret = { passphrase: string } | { recoveryKey: string }

export type RemovePersonFailure =
  /** What was typed is not this person's first name. */
  | 'name_mismatch'
  /** The passphrase, or the recovery key, does not open the vault. */
  | 'wrong_secret'
  /** They are the only person in the vault. */
  | 'last_person'
  /** They are no longer in the vault (removed a moment ago, from another tab). */
  | 'not_found'

/**
 * Whether what was typed is the first name, as a person would say it is:
 * spaces around it, capitals and the way an accent is encoded do not
 * matter. Nothing else is forgiven: not a part of the name, and not the
 * name with something after it.
 */
export function isSameFirstName(typed: string, firstName: string): boolean {
  const plain = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase('en')
  return plain(typed).length > 0 && plain(typed) === plain(firstName)
}

/**
 * Removes the handle's person and everything of theirs, when `typed` is
 * their first name, `secret` opens the vault, and they are not the last
 * person in it.
 *
 * The name is looked at first: it costs nothing, and a slip of the hand
 * should not need the key derivation to be told so.
 *
 * @param secret typed for this removal, not remembered from the unlock
 */
export async function removePerson(
  vault: ProfileVault,
  typed: string,
  secret: VaultSecret
): Promise<{ ok: true } | { ok: false; reason: RemovePersonFailure }> {
  const profile = await getProfileById(vault, vault.profileId)
  if (!profile) return { ok: false, reason: 'not_found' }
  if (!isSameFirstName(typed, profile.firstName)) return { ok: false, reason: 'name_mismatch' }
  if (!(await secretOpensVault(secret))) return { ok: false, reason: 'wrong_secret' }

  const outcome = removeProfile(vault)
  if (outcome === 'removed') return { ok: true }
  return { ok: false, reason: outcome === 'last' ? 'last_person' : 'not_found' }
}
