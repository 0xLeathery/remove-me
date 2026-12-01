import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// With chmod switched off, the only way the file can end up private is by
// being created that way.
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, chmodSync: () => {} }
})

import { closeDb, getDb, getDbPath } from '../index'

let dir: string
let savedUmask: number
const savedEnv = process.env.REMOVE_ME_DATA_DIR

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-db-mode-'))
  process.env.REMOVE_ME_DATA_DIR = join(dir, 'data')
  // The most permissive setting: nothing is masked off for us.
  savedUmask = process.umask(0)
})

afterEach(() => {
  closeDb()
  process.umask(savedUmask)
  rmSync(dir, { recursive: true, force: true })
  if (savedEnv === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedEnv
})

describe('the database file', () => {
  it('is created readable and writable by the owner only, never wider and narrowed afterwards', () => {
    getDb()
    expect(statSync(getDbPath()).mode & 0o777).toBe(0o600)
  })

  it('keeps that mode when rows are written', () => {
    const db = getDb()
    db.run("INSERT INTO settings (key, value, updated_at) VALUES ('a', '1', 'now')")
    closeDb()
    expect(statSync(getDbPath()).mode & 0o777).toBe(0o600)
  })
})
