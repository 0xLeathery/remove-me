import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBackup } from '../backup'
import { closeDb, dbFileExists, deleteDatabaseFiles, getDb, getDbPath } from '../index'

let dir: string
const savedEnv = process.env.REMOVE_ME_DATA_DIR

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-backup-'))
  process.env.REMOVE_ME_DATA_DIR = dir
})

afterEach(() => {
  closeDb()
  rmSync(dir, { recursive: true, force: true })
  if (savedEnv === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedEnv
})

describe('createBackup', () => {
  it('returns a complete SQLite file with the same content', () => {
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', 'now')")

    const bytes = createBackup()
    expect(bytes.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\u0000')

    const copyPath = join(dir, 'copy.db')
    writeFileSync(copyPath, bytes)
    const copy = new DatabaseSync(copyPath, { readOnly: true })
    try {
      expect(copy.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
      expect(copy.prepare("SELECT value FROM settings WHERE key = 'k'").get()).toEqual({ value: 'v' })
      expect(copy.prepare('PRAGMA user_version').get()).toEqual(
        getDb().get('PRAGMA user_version')
      )
    } finally {
      copy.close()
    }
  })

  it('leaves no temporary file in the data directory and keeps the database usable', () => {
    getDb()
    createBackup()
    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('after', 'v', 'now')")
  })

  it('does not create a database when there is none', () => {
    expect(() => createBackup()).toThrow()
    expect(dbFileExists()).toBe(false)
  })
})

describe('deleteDatabaseFiles', () => {
  it('closes the database and removes the file and any journal beside it', () => {
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', 'now')")
    const path = getDbPath()
    writeFileSync(`${path}-journal`, 'left over')

    deleteDatabaseFiles()

    expect(existsSync(path)).toBe(false)
    expect(readdirSync(dir)).toEqual([])
    expect(dbFileExists()).toBe(false)
  })

  it('is harmless when there is nothing to delete', () => {
    expect(() => deleteDatabaseFiles()).not.toThrow()
    expect(readdirSync(dir)).toEqual([])
  })

  it('leaves the next setup a fresh, empty database', () => {
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', 'now')")
    deleteDatabaseFiles()
    expect(getDb().all('SELECT key FROM settings')).toHaveLength(0)
  })
})
