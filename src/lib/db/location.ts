/**
 * Where the database lives. Kept apart from `./index` so that code which
 * must not open the database (the startup check) can ask.
 */
import { join, resolve } from 'node:path'

export const DB_FILE_NAME = 'remove-me.db'

/** The directory holding the database: `REMOVE_ME_DATA_DIR`, default `./data`. */
export function getDataDir(): string {
  const configured = process.env.REMOVE_ME_DATA_DIR?.trim()
  return resolve(configured ? configured : 'data')
}

/** Absolute path of the database file. */
export function getDbPath(): string {
  return join(getDataDir(), DB_FILE_NAME)
}
