/**
 * "Restore from a backup file": the only place a file comes into the app.
 *
 * The upload is treated as hostile.
 *
 * - It is written to a working file in the data directory (random name,
 *   mode 0600) and counted as it arrives: one byte over the limit and the
 *   reading stops. No name from the upload is used anywhere.
 * - It is then checked. It must be a SQLite file of exactly the size its
 *   own header gives (page size times page count): a file that lost any of
 *   its end, or has anything after the database, is refused before it is
 *   opened. SQLite itself would read a cut page as if the missing bytes
 *   were zeros, and would never look at bytes past the last page.
 * - Opened read-only, it must be in the journal mode this app writes, at a
 *   schema version this build knows, and its schema must be exactly what
 *   this app's own migrations make at that version: every table, index and
 *   trigger, statement for statement. A file with anything else in it (a
 *   trigger, a view, another table) is refused before a single row is
 *   read, so nothing the file defines is ever run. Only then are SQLite's
 *   integrity check run and the `vault_meta` row checked. Its key
 *   settings may not ask for more memory or time per unlock attempt than
 *   this build's own (`costsMoreThanOwn`).
 * - A file that fails is removed and nothing else is touched. A good file
 *   becomes the database by a rename, and is brought up to the current
 *   schema version when it is opened.
 * - Never over an existing vault: checked before the upload is read, and
 *   again at the moment the file is put in place.
 *
 * Restoring unlocks nothing. The vault opens with the passphrase or the
 * recovery key the backup was made under.
 */
import 'server-only'
import { chmodSync, closeSync, existsSync, linkSync, openSync, readSync, renameSync, rmSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { RESTORE_MAX_BYTES } from '@/lib/security/limits'
import { KDF_NAME, costsMoreThanOwn, parseKdfParams } from '@/lib/vault/kdf'
import { hardenConnection } from './defensive'
import { closeDb, dbFileExists, deleteDatabaseFiles, getDb, getDbPath } from './index'
import { migrate, migrations } from './migrations'
import { sweepTempFiles, tempPath } from './temp-files'

// The largest file a restore takes (50 MB) is defined with the other body
// caps, because the guard in front of the framework applies it first.
export { RESTORE_MAX_BYTES }

export type RestoreProblem =
  /** A vault is already here (or a database file that cannot be read, which is left alone). */
  | 'vault_exists'
  | 'empty'
  | 'too_large'
  | 'not_sqlite'
  /** A SQLite file whose size is not the size its header gives: cut short, or with bytes added. */
  | 'wrong_size'
  /** A SQLite file, but not a vault this app made. */
  | 'not_a_vault'
  /** Made by a later version of the app than this one. */
  | 'newer_version'
  /** A vault whose key settings ask for more work per unlock attempt than this build's own. */
  | 'too_costly'
  /** A vault, but the file does not pass SQLite's own check. */
  | 'damaged'

export type RestoreResult = { ok: true } | { ok: false; reason: RestoreProblem }

const SQLITE_MAGIC = Buffer.from('SQLite format 3\u0000', 'latin1')
const HEADER_BYTES = 100

/** The pieces of a web stream, one at a time. Stopping early cancels the stream. */
export async function* streamChunks(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      yield value
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

/**
 * Whether this install already has a vault. A database file that cannot be
 * opened counts as one: it may be a damaged vault, and is not ours to replace.
 */
function vaultPresent(): boolean {
  if (!dbFileExists()) return false
  try {
    return getDb().get('SELECT 1 AS found FROM vault_meta WHERE id = 1') !== undefined
  } catch {
    return true
  }
}

/** Writes the upload to `path`, counting. Stops at the first byte over the limit. */
async function receive(body: AsyncIterable<Uint8Array>, path: string): Promise<'empty' | 'too_large' | null> {
  const file = await open(path, 'wx', 0o600)
  let total = 0
  try {
    for await (const chunk of body) {
      total += chunk.byteLength
      if (total > RESTORE_MAX_BYTES) return 'too_large'
      await file.write(chunk)
    }
    await file.sync()
  } finally {
    await file.close()
  }
  return total === 0 ? 'empty' : null
}

interface SchemaRow {
  type: string
  name: string
  tbl_name: string
  sql: string | null
}

const SCHEMA_QUERY = 'SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name'
const knownSchemas = new Map<number, string>()

/** The schema this app's migrations make at `version`, as SQLite records it. */
function schemaAt(version: number): string {
  let known = knownSchemas.get(version)
  if (known === undefined) {
    const scratch = new DatabaseSync(':memory:')
    try {
      migrate(scratch, migrations.slice(0, version))
      known = JSON.stringify(scratch.prepare(SCHEMA_QUERY).all())
    } finally {
      scratch.close()
    }
    knownSchemas.set(version, known)
  }
  return known
}

function isWrappedKey(json: unknown): boolean {
  if (typeof json !== 'string') return false
  try {
    const value = JSON.parse(json) as { ciphertext?: unknown; iv?: unknown } | null
    return (
      typeof value === 'object' &&
      value !== null &&
      typeof value.ciphertext === 'string' &&
      value.ciphertext.length > 0 &&
      typeof value.iv === 'string' &&
      value.iv.length > 0
    )
  } catch {
    return false
  }
}

/**
 * Whether the file's one `vault_meta` row is a key record this app can
 * unlock with: `null` when it is, `too_costly` when it is one but asks for
 * more work per unlock attempt than this build's own settings, and
 * `not_a_vault` otherwise.
 */
function keyRecordProblem(rows: Record<string, unknown>[]): 'not_a_vault' | 'too_costly' | null {
  if (rows.length !== 1) return 'not_a_vault'
  const row = rows[0]
  if (row.id !== 1 || row.kdf !== KDF_NAME) return 'not_a_vault'
  if (typeof row.key_version !== 'number' || !Number.isInteger(row.key_version) || row.key_version < 1) return 'not_a_vault'
  if (typeof row.salt !== 'string' || Buffer.from(row.salt, 'base64').byteLength < 8) return 'not_a_vault'
  if (!isWrappedKey(row.wrapped_dek) || !isWrappedKey(row.recovery_wrapped_dek)) return 'not_a_vault'
  let params
  try {
    params = typeof row.kdf_params === 'string' ? parseKdfParams(JSON.parse(row.kdf_params)) : null
  } catch {
    return 'not_a_vault'
  }
  // Within the bounds any vault file is held to, and still no more than
  // this build itself would ask of the machine for each unlock attempt.
  if (!params) return 'not_a_vault'
  return costsMoreThanOwn(params) ? 'too_costly' : null
}

/**
 * The size a database file must have, from its header: the page size
 * (bytes 16 and 17) times the number of pages (bytes 28 to 31). `null` when
 * the header gives no size to hold the file to: a page size SQLite does
 * not use, no page count, or a page count the header marks as out of date
 * (the change counter at byte 24 and the "version valid for" number at
 * byte 92 differ). Every SQLite since 3.7.0 keeps the count current, and
 * so does every file this app writes.
 */
function sizeInHeader(header: Buffer): number | null {
  const stored = header.readUInt16BE(16)
  // 1 stands for 65,536, which does not fit in two bytes.
  const pageSize = stored === 1 ? 65536 : stored
  if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0) return null

  const pages = header.readUInt32BE(28)
  if (pages === 0 || header.readUInt32BE(24) !== header.readUInt32BE(92)) return null
  return pageSize * pages
}

/**
 * Checks a file that claims to be a backup, without changing it.
 *
 * @returns what is wrong with it, or `null` when it can become the vault
 */
export function checkBackupFile(path: string): RestoreProblem | null {
  const size = statSync(path).size
  if (size === 0) return 'empty'
  if (size > RESTORE_MAX_BYTES) return 'too_large'

  const header = Buffer.alloc(HEADER_BYTES)
  const fd = openSync(path, 'r')
  try {
    if (readSync(fd, header, 0, HEADER_BYTES, 0) < HEADER_BYTES) return 'not_sqlite'
  } finally {
    closeSync(fd)
  }
  if (!header.subarray(0, SQLITE_MAGIC.byteLength).equals(SQLITE_MAGIC)) return 'not_sqlite'
  // Before anything else in the file is trusted: every byte the header
  // promises is here, and nothing is after them. A header that promises
  // no size (a page size SQLite does not use, or a page count it marks as
  // out of date) is not one any file of this app has: that is "not a
  // backup of this app", not "part of it is missing".
  const promised = sizeInHeader(header)
  if (promised === null) return 'not_a_vault'
  if (promised !== size) return 'wrong_size'
  // Bytes 18 and 19: the file format versions. 1 is the rollback-journal
  // format this app writes. Anything else (write-ahead log) would have
  // SQLite look for, or create, other files beside this one.
  if (header[18] !== 1 || header[19] !== 1) return 'not_a_vault'

  let db: DatabaseSync
  try {
    db = new DatabaseSync(path, { readOnly: true })
  } catch {
    return 'not_sqlite'
  }
  try {
    // Nothing in the file's schema is trusted, and nothing is written.
    // Throws on a runtime that cannot do it, and the file is then refused.
    hardenConnection(db)
    db.exec('PRAGMA query_only = ON')

    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    if (!Number.isInteger(version) || version < 1) return 'not_a_vault'
    if (version > migrations.length) return 'newer_version'

    // The whole schema, word for word, before any table is read.
    const schema = db.prepare(SCHEMA_QUERY).all() as unknown as SchemaRow[]
    if (JSON.stringify(schema) !== schemaAt(version)) return 'not_a_vault'

    const check = db.prepare('PRAGMA integrity_check').all()
    if (check.length !== 1 || check[0].integrity_check !== 'ok') return 'damaged'

    const meta = db
      .prepare('SELECT id, kdf, kdf_params, salt, wrapped_dek, recovery_wrapped_dek, key_version FROM vault_meta')
      .all()
    return keyRecordProblem(meta)
  } catch {
    // SQLite could not read it as a database after all.
    return 'damaged'
  } finally {
    db.close()
  }
}

/**
 * Makes the checked working file the database. Runs without a pause, so no
 * other request of this server can set up a vault in between.
 */
function place(workingFile: string): RestoreResult {
  // Setting up a vault, or another restore, may have finished while this
  // upload was being read and checked.
  if (vaultPresent()) return { ok: false, reason: 'vault_exists' }

  // No vault: at most an empty database nobody set up, or a journal a
  // deleted vault left. Neither may be read into the restored file.
  deleteDatabaseFiles()

  const target = getDbPath()
  try {
    // A hard link fails if the name is taken, whoever took it.
    linkSync(workingFile, target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' || existsSync(target)) {
      return { ok: false, reason: 'vault_exists' }
    }
    // A filesystem without hard links.
    renameSync(workingFile, target)
  }

  try {
    try {
      chmodSync(target, 0o600)
    } catch {}
    // Opens it and brings an earlier schema version up to date.
    if (!vaultPresent() || getDb().get('PRAGMA user_version')?.user_version !== migrations.length) {
      throw new Error('The restored file did not open as a vault')
    }
  } catch {
    // Only what was put there a moment ago.
    deleteDatabaseFiles()
    return { ok: false, reason: 'damaged' }
  }
  closeDb()
  return { ok: true }
}

/**
 * Receives an upload, checks it, and makes it the vault when there is none.
 *
 * @param body the upload's bytes as they arrive
 * @returns why nothing was restored, or `{ ok: true }`. In every case, and
 *   when the upload breaks off (which throws), no working file is left.
 */
export async function restoreBackup(body: AsyncIterable<Uint8Array>): Promise<RestoreResult> {
  if (vaultPresent()) return { ok: false, reason: 'vault_exists' }
  sweepTempFiles()

  const workingFile = tempPath('restore')
  try {
    const receiveProblem = await receive(body, workingFile)
    if (receiveProblem) return { ok: false, reason: receiveProblem }

    const problem = checkBackupFile(workingFile)
    if (problem) return { ok: false, reason: problem }

    return place(workingFile)
  } finally {
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      rmSync(`${workingFile}${suffix}`, { force: true })
    }
  }
}
