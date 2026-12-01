import type { DatabaseSync } from 'node:sqlite'
import { sql as initial } from './001-initial'
import { sql as identifierPosition } from './002-identifier-position'
import { sql as complaintDates } from './003-complaint-dates'

/**
 * Migrations in order. The position in this list (starting at 1) is the
 * schema version stored in `PRAGMA user_version`. Never edit or reorder a
 * migration that has shipped: add a new numbered module and append it here.
 * They are TypeScript modules exporting SQL so the bundler ships them.
 */
export const migrations: readonly string[] = [initial, identifierPosition, complaintDates]

/**
 * Applies every migration the database has not seen yet, each in its own
 * transaction together with its version bump. Returns the resulting version.
 */
export function migrate(db: DatabaseSync, steps: readonly string[] = migrations): number {
  const row = db.prepare('PRAGMA user_version').get()
  let version = Number(row?.user_version ?? 0)

  if (version > steps.length) {
    throw new Error(
      `The database is at schema version ${version}, newer than this version of the app (${steps.length}).`
    )
  }

  while (version < steps.length) {
    const next = version + 1
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(steps[version])
      db.exec(`PRAGMA user_version = ${next}`)
      db.exec('COMMIT')
    } catch (error) {
      // A failing ROLLBACK must not replace the error that caused it.
      try {
        db.exec('ROLLBACK')
      } catch {}
      throw error
    }
    version = next
  }

  return version
}
