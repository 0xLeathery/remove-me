/**
 * A consistent copy of the database file, for "Download backup".
 *
 * `VACUUM INTO` writes a complete, compacted copy as of one moment, even
 * while the app keeps using the database. The copy is as private as the
 * original: everything personal in it is still sealed, and it opens with
 * the same passphrase or recovery key.
 */
import 'server-only'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dbFileExists, getDb } from './index'

/**
 * Returns the bytes of a backup copy.
 * @throws when there is no database yet (it is not created for this)
 */
export function createBackup(): Buffer {
  if (!dbFileExists()) throw new Error('There is no database to back up')

  // A private directory (mode 0700) outside the data directory, removed
  // again whatever happens.
  const dir = mkdtempSync(join(tmpdir(), 'remove-me-backup-'))
  try {
    const path = join(dir, 'backup.db')
    getDb().run('VACUUM INTO ?', path)
    return readFileSync(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
