/**
 * Removing a person from the vault.
 *
 * It cannot be undone, so it is asked for by typing the person's first
 * name, and the comparison is made here, on the server, against the name
 * in the vault: what the browser says it compared is not trusted.
 *
 * Only the person the handle is for can be removed, which for a page or an
 * action is the active person of the session: there is no "remove the
 * person with this ID".
 */
import 'server-only'
import { getProfileById, removeProfile } from '@/lib/db/repositories/profiles'
import type { ProfileVault } from './scope'

export type RemovePersonFailure =
  /** What was typed is not this person's first name. */
  | 'name_mismatch'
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
 * their first name and they are not the last person in the vault.
 */
export async function removePerson(
  vault: ProfileVault,
  typed: string
): Promise<{ ok: true } | { ok: false; reason: RemovePersonFailure }> {
  const profile = await getProfileById(vault, vault.profileId)
  if (!profile) return { ok: false, reason: 'not_found' }
  if (!isSameFirstName(typed, profile.firstName)) return { ok: false, reason: 'name_mismatch' }

  const outcome = removeProfile(vault)
  if (outcome === 'removed') return { ok: true }
  return { ok: false, reason: outcome === 'last' ? 'last_person' : 'not_found' }
}
