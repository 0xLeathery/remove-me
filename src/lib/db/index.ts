/**
 * The app's single SQLite database (`node:sqlite`), behind a small adapter.
 *
 * - Opened lazily by `getDb()` on first use, never at import, so `next build`
 *   and module loading never touch the disk.
 * - One handle per process, kept on `globalThis` so every bundle (route
 *   handlers, server components, server actions) and every dev-mode reload
 *   shares it.
 * - The file is `remove-me.db` in `REMOVE_ME_DATA_DIR` (default `./data`).
 * - Every open is defensive (`./defensive.ts`): defensive mode on and
 *   `trusted_schema` off, whoever wrote the file.
 *
 * Repositories call `getDb()` inside each function. Personal data goes only
 * into `sealed` columns, sealed by `src/lib/vault`.
 */
import 'server-only'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { hardenConnection } from './defensive'
import { getDataDir, getDbPath } from './location'
import { migrate } from './migrations'

export { DB_FILE_NAME, getDataDir, getDbPath } from './location'

export type SqlValue = SQLInputValue

export interface RunResult {
  changes: number
  lastInsertRowid: number
}

/** The adapter repositories use. All calls are synchronous. */
export interface Db {
  /** Runs one or more statements that take no parameters and return nothing. */
  exec(sql: string): void
  /** Runs one statement with positional `?` parameters. */
  run(sql: string, ...params: SqlValue[]): RunResult
  /** Returns the first row, or `undefined` when there is none. */
  get<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T | undefined
  /** Returns every row. */
  all<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T[]
  /** Runs `fn` in a transaction: commits when it returns, rolls back when it throws. Do not nest. */
  transaction<T>(fn: () => T): T
}

interface OpenDatabase {
  path: string
  raw: DatabaseSync
  db: Db
}

const SLOT = Symbol.for('remove-me.db')
const store = globalThis as { [SLOT]?: OpenDatabase }

/**
 * Whether the database file exists on disk. Does not open or create it, so
 * it is safe to call when deciding if a vault has been set up.
 */
export function dbFileExists(): boolean {
  return existsSync(getDbPath())
}

function wrap(raw: DatabaseSync): Db {
  return {
    exec(sql) {
      raw.exec(sql)
    },
    run(sql, ...params) {
      const result = raw.prepare(sql).run(...params)
      return {
        changes: Number(result.changes),
        lastInsertRowid: Number(result.lastInsertRowid),
      }
    },
    get<T>(sql: string, ...params: SqlValue[]) {
      return raw.prepare(sql).get(...params) as T | undefined
    },
    all<T>(sql: string, ...params: SqlValue[]) {
      return raw.prepare(sql).all(...params) as T[]
    },
    transaction(fn) {
      raw.exec('BEGIN IMMEDIATE')
      try {
        const result = fn()
        raw.exec('COMMIT')
        return result
      } catch (error) {
        // A failing ROLLBACK (for example when SQLite already ended the
        // transaction) must not replace the error that caused it.
        try {
          raw.exec('ROLLBACK')
        } catch {}
        throw error
      }
    },
  }
}

/**
 * Creates the database file empty and private to the owner (0600) before
 * SQLite opens it. SQLite would create it with the default mode, readable
 * by other local accounts until it was narrowed. Journal files take the
 * mode of the database file.
 */
function createPrivateFile(path: string): void {
  try {
    closeSync(openSync(path, 'wx', 0o600))
  } catch (error) {
    // Lost a race with another opener: the file is there, which is all we need.
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
}

function open(path: string): OpenDatabase {
  mkdirSync(getDataDir(), { recursive: true, mode: 0o700 })
  // The file holds ciphertext, but there is no reason for other local
  // accounts to read it.
  if (existsSync(path)) {
    // A file from an earlier version or a restored backup may be wider.
    // Not every filesystem supports modes.
    try {
      chmodSync(path, 0o600)
    } catch {}
  } else {
    createPrivateFile(path)
  }
  const raw = new DatabaseSync(path)
  try {
    // Before anything in the file is read: the file may not be one this
    // app wrote (a restored backup, or one changed on disk). Throws on a
    // runtime that cannot do it, and the connection is then closed unused.
    hardenConnection(raw)
    raw.exec('PRAGMA journal_mode = DELETE')
    raw.exec('PRAGMA foreign_keys = ON')
    // Wait a little for a lock another process holds on the file (a backup
    // tool, a sync client, a test changing it), instead of failing at once
    // with "database is locked".
    raw.exec('PRAGMA busy_timeout = 5000')
    // What is deleted is overwritten with zeros, not just marked as free:
    // a discarded draft, and a person removed from the vault, leave nothing
    // in the file's unused space (their rows' plaintext columns included).
    raw.exec('PRAGMA secure_delete = ON')
    migrate(raw)
  } catch (error) {
    raw.close()
    throw error
  }
  return { path, raw, db: wrap(raw) }
}

/**
 * Returns the shared database, opening it (and creating the data directory,
 * the file and the schema) on first use.
 */
export function getDb(): Db {
  const path = getDbPath()
  const current = store[SLOT]
  if (current && current.path === path) return current.db
  if (current) closeDb()

  const opened = open(path)
  store[SLOT] = opened
  return opened.db
}

/**
 * Closes the shared database if it is open. The next `getDb()` reopens it.
 * Needed before the file is deleted or replaced.
 */
export function closeDb(): void {
  const current = store[SLOT]
  if (!current) return
  delete store[SLOT]
  current.raw.close()
}

/**
 * Closes the database and deletes its file, with any journal files SQLite
 * left beside it. The data directory itself stays. For "Delete everything":
 * the caller clears the vault key first (`lockVault()`).
 */
export function deleteDatabaseFiles(): void {
  const path = getDbPath()
  closeDb()
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`${path}${suffix}`, { force: true })
  }
}
