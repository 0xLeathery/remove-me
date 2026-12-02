/**
 * Which one-off actions (things a person does once, outside any request,
 * such as joining a national opt-out register) a profile has marked as
 * done, and on which day.
 *
 * One `settings` row per profile, with everything in its `sealed` column:
 * that a person has done a particular thing is about them, so neither the
 * action nor the date is readable in the database file. The row's key
 * holds only the profile's ID.
 *
 * What is readable: that the row exists (so, that this profile has marked
 * at least one action as done) and `updated_at`, the moment it was last
 * written. The README's list of what is not encrypted says so.
 */
import 'server-only'
import { getDb } from '@/lib/db'
import type { ProfileVault } from '@/lib/profile/scope'

/** Action ID → the day it was done (`YYYY-MM-DD`). */
export type DoneActions = Record<string, { doneOn: string }>

function rowKey(profileId: string): string {
  return `one_off_actions:${profileId}`
}

/** What this profile has marked as done. Empty when nothing is. */
export async function getDoneActions(vault: ProfileVault): Promise<DoneActions> {
  const key = rowKey(vault.profileId)
  const row = getDb().get<{ sealed: string | null }>('SELECT sealed FROM settings WHERE key = ?', key)
  if (!row?.sealed) return {}
  return vault.open<DoneActions>('settings', key, row.sealed)
}

/**
 * Removes this profile's record of what it has done: part of removing a
 * person from the vault. Synchronous, for use inside that transaction
 * (`removeProfile`).
 */
export function removeDoneActions(scope: ProfileVault): void {
  getDb().run('DELETE FROM settings WHERE key = ?', rowKey(scope.profileId))
}

/**
 * Marks an action as done by this profile on `doneOn`, or, with `null`, takes the mark off.
 * The row goes when nothing is marked any more.
 *
 * The row holds every mark of the profile in one sealed value, so a write
 * is "read it, change it, seal it, write it", and sealing is asynchronous.
 * The write itself is one transaction that goes ahead only while the row
 * is still as it was read; when another write got in first, the whole
 * step is done again from what is stored now. Two marks made at the same
 * moment are therefore both kept.
 *
 * The same transaction checks that the profile is still in the vault. The
 * row is tied to its person only by the ID in its key (no foreign key), so
 * a mark that arrives while that person is being removed would otherwise
 * leave a row that belongs to nobody.
 *
 * @returns false, and nothing is written, when the profile is no longer in the vault
 */
export async function setActionDone(
  vault: ProfileVault,
  actionId: string,
  doneOn: string | null
): Promise<boolean> {
  const key = rowKey(vault.profileId)
  const db = getDb()
  const read = () => db.get<{ sealed: string | null }>('SELECT sealed FROM settings WHERE key = ?', key)?.sealed ?? null

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const before = read()
    const done = before ? await vault.open<DoneActions>('settings', key, before) : {}
    if (doneOn === null) delete done[actionId]
    else done[actionId] = { doneOn }
    const sealed = Object.keys(done).length === 0 ? null : await vault.seal('settings', key, done)

    const outcome = db.transaction((): 'written' | 'changed' | 'gone' => {
      // Sealing yielded to other requests: the person may have been removed meanwhile.
      if (!db.get('SELECT 1 AS found FROM profiles WHERE id = ?', vault.profileId)) return 'gone'
      // Or another mark of theirs written: look again before writing.
      if (read() !== before) return 'changed'
      if (sealed === null) {
        db.run('DELETE FROM settings WHERE key = ?', key)
      } else {
        db.run(
          `INSERT INTO settings (key, sealed, updated_at) VALUES (?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET sealed = excluded.sealed, updated_at = excluded.updated_at`,
          key,
          sealed,
          new Date().toISOString()
        )
      }
      return 'written'
    })
    if (outcome === 'written') return true
    if (outcome === 'gone') return false
  }
  throw new Error('The one-off actions could not be saved: the record kept changing')
}
