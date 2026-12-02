/**
 * Working files for "Download backup" and "Restore from a backup file".
 *
 * They live in the data directory, beside the database: the same private
 * place (mode 0700), on the same disk, so a checked upload becomes the
 * database by a rename. Each has a random name; nothing a person or a
 * browser supplies is ever part of a path.
 *
 * Every caller removes its own file. `sweepTempFiles` is for the ones a
 * killed process left.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { getDataDir } from './location'

const NAME = /^\.(backup|restore)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/

/** Longer than any download or upload of a file this size takes. */
const STALE_AFTER_MS = 15 * 60 * 1000

/** A new path for a working file in the data directory, which is created if missing. */
export function tempPath(kind: 'backup' | 'restore'): string {
  const dir = getDataDir()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return join(dir, `.${kind}-${randomUUID()}.tmp`)
}

/**
 * Removes working files nobody can still be using: by default those last
 * written more than 15 minutes ago, or every one with `olderThanMs` 0
 * (at startup, when no request is running). Never creates the data
 * directory, and never fails.
 */
export function sweepTempFiles(olderThanMs: number = STALE_AFTER_MS): void {
  const dir = getDataDir()
  try {
    if (!existsSync(dir)) return
    const now = Date.now()
    for (const name of readdirSync(dir)) {
      if (!NAME.test(name)) continue
      const path = join(dir, name)
      try {
        if (now - statSync(path).mtimeMs < olderThanMs) continue
        rmSync(path, { force: true })
        rmSync(`${path}-journal`, { force: true })
      } catch {}
    }
  } catch {}
}
