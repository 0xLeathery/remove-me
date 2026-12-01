/**
 * Which one-off actions (things a person does once, outside any request,
 * such as joining a national opt-out register) a profile has marked as
 * done, and on which day.
 *
 * One `settings` row per profile, with everything in its `sealed` column:
 * that a person has done a particular thing is about them, so neither the
 * action nor the date is readable in the database file. The row's key
 * holds only the profile's ID.
 */
import 'server-only'
import { getDb } from '@/lib/db'
import type { UnlockedVault } from '@/lib/vault'

/** Action ID → the day it was done (`YYYY-MM-DD`). */
export type DoneActions = Record<string, { doneOn: string }>

function rowKey(profileId: string): string {
  return `one_off_actions:${profileId}`
}

/** What the profile has marked as done. Empty when nothing is. */
export async function getDoneActions(vault: UnlockedVault, profileId: string): Promise<DoneActions> {
  const key = rowKey(profileId)
  const row = getDb().get<{ sealed: string | null }>('SELECT sealed FROM settings WHERE key = ?', key)
  if (!row?.sealed) return {}
  return vault.open<DoneActions>('settings', key, row.sealed)
}

/**
 * Marks an action as done on `doneOn`, or, with `null`, takes the mark off.
 * The row goes when nothing is marked any more.
 */
export async function setActionDone(
  vault: UnlockedVault,
  profileId: string,
  actionId: string,
  doneOn: string | null
): Promise<void> {
  const key = rowKey(profileId)
  const done = await getDoneActions(vault, profileId)
  if (doneOn === null) delete done[actionId]
  else done[actionId] = { doneOn }

  if (Object.keys(done).length === 0) {
    getDb().run('DELETE FROM settings WHERE key = ?', key)
    return
  }
  const sealed = await vault.seal('settings', key, done)
  getDb().run(
    `INSERT INTO settings (key, sealed, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET sealed = excluded.sealed, updated_at = excluded.updated_at`,
    key,
    sealed,
    new Date().toISOString()
  )
}
