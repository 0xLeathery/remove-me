/**
 * Shared setup for repository tests: a temporary data directory holding a
 * real vault (with a cheap key derivation), and a sealing handle like the
 * one `requireUnlocked()` gives pages.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDb, getDbPath } from '@/lib/db'
import type { UnlockedVault } from '@/lib/vault'
import { createVault, lockVault, openSealed, seal } from '@/lib/vault/core'

/** The only identity that may appear in tests. */
export const PERSONA = {
  firstName: 'Zebediah',
  lastName: 'Quartermaine',
  email: 'zeb.quartermaine@example.test',
  jurisdiction: 'AU-QLD',
} as const

export const vault: UnlockedVault = { seal, open: openSealed }

export interface TestVault {
  dir: string
  /** Closes the database and returns the file's bytes. */
  fileBytes(): Buffer
  cleanup(): void
}

export async function createTestVault(): Promise<TestVault> {
  const saved = process.env.REMOVE_ME_DATA_DIR
  const dir = mkdtempSync(join(tmpdir(), 'remove-me-repo-'))
  process.env.REMOVE_ME_DATA_DIR = dir
  await createVault('correct horse battery staple', { kdfParams: { N: 2 ** 14, r: 8, p: 1 } })

  return {
    dir,
    fileBytes() {
      const path = getDbPath()
      closeDb()
      return readFileSync(path)
    },
    cleanup() {
      lockVault()
      closeDb()
      rmSync(dir, { recursive: true, force: true })
      if (saved === undefined) delete process.env.REMOVE_ME_DATA_DIR
      else process.env.REMOVE_ME_DATA_DIR = saved
    },
  }
}

/** Fails when `needle` appears in `haystack` as UTF-8 or UTF-16 (either byte order). */
export function containsText(haystack: Buffer, needle: string): boolean {
  const utf16le = Buffer.from(needle, 'utf16le')
  const utf16be = Buffer.from(utf16le).swap16()
  return (
    haystack.includes(Buffer.from(needle, 'utf8')) ||
    haystack.includes(utf16le) ||
    haystack.includes(utf16be)
  )
}
