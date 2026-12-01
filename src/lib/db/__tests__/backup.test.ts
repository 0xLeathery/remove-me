import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BACKUP_CHUNK_BYTES, openBackup, type BackupCopy } from '../backup'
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

/** Reads a backup copy to its end, as the download does. */
async function piecesOf(copy: BackupCopy): Promise<Uint8Array[]> {
  const pieces: Uint8Array[] = []
  const reader = copy.stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return pieces
    pieces.push(value)
  }
}

async function bytesOf(copy: BackupCopy): Promise<Buffer> {
  return Buffer.concat(await piecesOf(copy))
}

describe('openBackup', () => {
  it('gives a complete SQLite file with the same content, and says how long it is', async () => {
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', 'now')")

    const copy = openBackup()
    const bytes = await bytesOf(copy)
    expect(bytes.byteLength).toBe(copy.size)
    expect(bytes.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\u0000')

    const copyPath = join(dir, 'copy.db')
    writeFileSync(copyPath, bytes)
    const opened = new DatabaseSync(copyPath, { readOnly: true })
    try {
      expect(opened.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
      expect(opened.prepare("SELECT value FROM settings WHERE key = 'k'").get()).toEqual({ value: 'v' })
      expect(opened.prepare('PRAGMA user_version').get()).toEqual(getDb().get('PRAGMA user_version'))
    } finally {
      opened.close()
    }
  })

  it('hands the file over in pieces, never as one block', async () => {
    // Enough rows for a file of several pieces.
    const filler = 'x'.repeat(4000)
    for (let i = 0; i < 100; i += 1) {
      getDb().run("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 'now')", `k${i}`, filler)
    }
    const copy = openBackup()
    const sizes = (await piecesOf(copy)).map((piece) => piece.byteLength)
    expect(sizes.length).toBeGreaterThan(1)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(BACKUP_CHUNK_BYTES)
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(copy.size)
  })

  // The copy has no name from the moment it is made: if the download is
  // dropped, or the server dies, nothing is left for anyone to clear up.
  it.skipIf(process.platform === 'win32')('leaves no file behind even when nobody reads the copy', async () => {
    getDb()
    const copy = openBackup()
    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    await copy.stream.cancel()
  })

  it('leaves no temporary file once the copy is read or dropped, and keeps the database usable', async () => {
    getDb()
    await bytesOf(openBackup())
    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    await openBackup().stream.cancel()
    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('after', 'v', 'now')")
  })

  it('keeps its working file private and inside the data directory', () => {
    getDb()
    const seen: { path: string; mode: number }[] = []
    const copy = openBackup((path) => seen.push({ path, mode: statSync(path).mode & 0o777 }))
    expect(seen).toHaveLength(1)
    expect(dirname(seen[0].path)).toBe(dir)
    expect(seen[0].mode).toBe(0o600)
    return copy.stream.cancel()
  })

  it('clears away a working file an earlier run left, but not one still in use', async () => {
    getDb()
    const old = join(dir, '.backup-00000000-0000-4000-8000-000000000000.tmp')
    const recent = join(dir, '.restore-00000000-0000-4000-8000-000000000001.tmp')
    writeFileSync(old, 'left over')
    writeFileSync(recent, 'in use')
    const longAgo = new Date(Date.now() - 60 * 60 * 1000)
    utimesSync(old, longAgo, longAgo)

    await openBackup().stream.cancel()

    expect(readdirSync(dir).sort()).toEqual([basename(recent), 'remove-me.db'].sort())
  })

  it('does not create a database when there is none', () => {
    expect(() => openBackup()).toThrow()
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
