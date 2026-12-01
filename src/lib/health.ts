/**
 * Whether the app can do its work, for `GET /healthz`.
 *
 * Three checks, none of which touches the vault or its database file:
 * - the data directory exists (it is created if missing) and can be written;
 * - `node:sqlite` can create, write and read a database there;
 * - the registry files load and validate.
 *
 * The checks write to the data directory, and `/healthz` needs no session,
 * so any page on the machine can make the browser ask. `healthStatus`
 * therefore runs them at most once in 30 seconds and gives the result it
 * kept in between.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { getDataDir } from '@/lib/db/location'
import { getRegistry } from '@/lib/registry'

export type HealthCheck = 'data_dir' | 'sqlite' | 'registry'

/** Creates the data directory if needed and a private empty file in it. */
function checkDataDir(probe: string): void {
  mkdirSync(getDataDir(), { recursive: true, mode: 0o700 })
  closeSync(openSync(probe, 'wx', 0o600))
}

/** Opens the probe file as a database, writes a row and reads it back. */
function checkSqlite(probe: string): void {
  const db = new DatabaseSync(probe)
  try {
    db.exec('CREATE TABLE probe (id INTEGER PRIMARY KEY, note TEXT NOT NULL) STRICT')
    db.prepare('INSERT INTO probe (note) VALUES (?)').run('ok')
    const row = db.prepare('SELECT note FROM probe').get()
    if (row?.note !== 'ok') throw new Error('The row did not read back')
  } finally {
    db.close()
  }
}

/**
 * Runs the checks in order and returns the names of those that failed
 * (empty when the app is healthy). A check that depends on a failed one is
 * reported as failed too.
 */
export function failedHealthChecks(): HealthCheck[] {
  const failed: HealthCheck[] = []
  // A scratch database beside where the vault's would be, never the vault's
  // own file: that must not exist before setup.
  const probe = join(getDataDir(), `.healthz-${randomUUID()}.db`)

  try {
    try {
      checkDataDir(probe)
    } catch {
      failed.push('data_dir')
    }

    if (failed.length > 0) {
      failed.push('sqlite')
    } else {
      try {
        checkSqlite(probe)
      } catch {
        failed.push('sqlite')
      }
    }
  } finally {
    for (const suffix of ['', '-journal']) {
      try {
        rmSync(`${probe}${suffix}`, { force: true })
      } catch {}
    }
  }

  try {
    getRegistry()
  } catch {
    failed.push('registry')
  }

  return failed
}

/** How long a result is reused before the checks are run again. */
export const HEALTH_REUSE_MS = 30_000

export interface HealthStatus {
  /** The checks that failed; empty when the app is healthy. */
  failed: HealthCheck[]
  /** False when this is the result kept from an earlier call. */
  fresh: boolean
}

interface KeptStatus {
  /** When the checks were started, on a clock that only runs forwards. */
  at: number
  dataDir: string
  failed: HealthCheck[]
}

const SLOT = Symbol.for('remove-me.health')
const store = globalThis as { [SLOT]?: KeptStatus }

/**
 * The result of the health checks, run now or kept from a run less than
 * 30 seconds ago.
 *
 * A kept result is used only for the same data directory and only while
 * it is younger than `HEALTH_REUSE_MS`, counted from before its checks
 * began: an "ok" can never stand in for a directory that broke more than
 * 30 seconds ago. A failure is kept for the same time, so a server that
 * cannot work is not made to try on every request either.
 *
 * @param now for tests: milliseconds on a clock that only runs forwards
 */
export function healthStatus(now: number = performance.now()): HealthStatus {
  const dataDir = getDataDir()
  const kept = store[SLOT]
  if (kept && kept.dataDir === dataDir && now >= kept.at && now - kept.at < HEALTH_REUSE_MS) {
    return { failed: [...kept.failed], fresh: false }
  }

  const failed = failedHealthChecks()
  store[SLOT] = { at: now, dataDir, failed }
  return { failed: [...failed], fresh: true }
}

/** Drops the kept result, so the next call runs the checks. For tests. */
export function forgetHealthStatus(): void {
  delete store[SLOT]
}
