/**
 * Checks made once when the server starts (see `src/instrumentation.ts`),
 * before it answers any request. Nothing here opens the database or reads
 * the vault. (The SQLite check uses a scratch database in memory.)
 */
import { sep } from 'node:path'
import { defensiveProblem } from '@/lib/db/defensive'
import { getDataDir } from '@/lib/db/location'
import { nodeProblem } from '@/lib/node-floor'
import { readAllowedHosts } from '@/lib/security/request-guard'

export interface StartupReport {
  /** A reason the server must not start, or `null`. */
  fatal: string | null
  /** Things the operator should fix; the server starts anyway. */
  warnings: string[]
}

/**
 * The standalone server (`.next/standalone/server.js`) changes its working
 * directory to its own folder. Run by hand with no `REMOVE_ME_DATA_DIR`,
 * the default `./data` would then sit inside the build, where the next
 * `npm run build` deletes it, vault and all.
 *
 * @param dataDir an absolute path
 * @returns what is wrong, or `null`
 */
export function dataDirProblem(dataDir: string): string | null {
  const parts = dataDir.split(sep)
  const insideBuild = parts.some((part, index) => part === '.next' && parts[index + 1] === 'standalone')
  if (!insideBuild) return null
  return (
    `The data directory would be ${dataDir}, inside the build folder (.next${sep}standalone). ` +
    'The next build would delete it, and the vault with it. ' +
    'Start the app with `npm start`, or set REMOVE_ME_DATA_DIR to a directory outside the build.'
  )
}

/** Runs every startup check against the current environment. */
export function checkStartup(): StartupReport {
  const warnings = readAllowedHosts(process.env.REMOVE_ME_ALLOWED_HOSTS).unusable.map(
    (entry) =>
      `REMOVE_ME_ALLOWED_HOSTS: the entry "${entry}" can never match a request and is ignored. ` +
      'Write a host name, optionally with a port (for example nas.home.arpa or nas.home.arpa:8443), ' +
      'with no scheme, path or wildcard.'
  )
  // An older Node.js first: it is the plainest thing to be told, and the
  // cause of the next one. (The production server has already checked it,
  // before it loaded the framework; this is what `next dev` gets.) Then a
  // runtime whose SQLite cannot be made defensive, which would fail at the
  // first page that opens the vault. Say so now, and do not start.
  return {
    fatal: nodeProblem(process.versions.node) ?? dataDirProblem(getDataDir()) ?? defensiveProblem(),
    warnings,
  }
}
