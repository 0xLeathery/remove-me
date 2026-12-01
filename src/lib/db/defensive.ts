/**
 * Defensive settings for every connection to a vault file.
 *
 * The file the app opens may not be one it wrote: "Restore from a backup
 * file" brings one in from outside, and anyone who can write the data
 * directory can change the one that is there. The restore check holds an
 * upload's schema to this app's own, statement for statement, before the
 * file is taken. These settings are the second line, and apply to every
 * open, restored or not:
 *
 * - **Defensive mode** (`SQLITE_DBCONFIG_DEFENSIVE`): SQL cannot change the
 *   schema table or other internals of the file, even with
 *   `PRAGMA writable_schema`.
 * - **`trusted_schema` off**: functions and virtual tables named inside
 *   the file's schema (in a view, a trigger, a default, an index) run only
 *   when SQLite marks them harmless. The app's own queries are not affected.
 *
 * What the runtime offers, checked for M3c:
 *
 * - `database.enableDefensive(active)` and the `defensive` option of
 *   `new DatabaseSync()` were added to `node:sqlite` in Node.js 24.12, and
 *   defensive mode has been the default for a new connection since 24.14
 *   (the Node.js 24.15.0 documentation of `node:sqlite`, read 2026-12-01).
 *   Run and seen to work on Node.js 24.23.0. **Not run on 24.15.0**, the
 *   stated minimum: it rests on that documentation.
 * - The app does not rely on the default. On every connection
 *   (`hardenConnection`) it turns defensive mode on itself and refuses to
 *   use the connection where the runtime has no way to do that, turns
 *   `trusted_schema` off, and reads that pragma back to check it took.
 *   Whether defensive mode really took is **not** checked per connection:
 *   the proof (the schema table refusing a write) is made once, when the
 *   server starts, on a scratch database in memory (`defensiveProblem`,
 *   from `checkStartup`), and the server does not start on a runtime that
 *   fails it.
 *
 * No server-only import: the start-up check runs before any request.
 */
import { DatabaseSync } from 'node:sqlite'

/** The part of a `node:sqlite` connection these settings need. `enableDefensive` is missing before Node.js 24.12. */
export interface Hardenable {
  enableDefensive?: (active: boolean) => void
  exec(sql: string): void
  prepare(sql: string): { get(): unknown }
}

const NEEDED = 'Node.js 24.15 or later is needed'

function refusal(what: string): string {
  return `${what} (this is Node.js ${process.version}; ${NEEDED}). The app will not open a vault file without it.`
}

/**
 * Turns defensive mode on and the trust in the file's schema off, on a
 * connection that has just been opened, and checks that both took.
 *
 * @throws when the runtime cannot do either. The connection must then not be used.
 */
export function hardenConnection(connection: Hardenable): void {
  if (typeof connection.enableDefensive !== 'function') {
    throw new Error(refusal('This runtime’s SQLite has no way to turn defensive mode on'))
  }
  connection.enableDefensive(true)
  connection.exec('PRAGMA trusted_schema = OFF')

  const trusted = (connection.prepare('PRAGMA trusted_schema').get() as { trusted_schema?: unknown } | undefined)
    ?.trusted_schema
  if (trusted !== 0) {
    throw new Error(refusal('This runtime’s SQLite did not turn trusted_schema off'))
  }
}

/**
 * Whether this runtime's SQLite can be made defensive: `null`, or what is
 * wrong, in words for the person who starts the server. Tried on a scratch
 * database in memory: nothing on disk is opened or created.
 *
 * The proof that defensive mode is on is the thing it exists to stop: with
 * `writable_schema` on, a statement that rewrites a table's definition in
 * the schema table must be refused.
 *
 * @param open for tests: stands in for the runtime's own `DatabaseSync`
 */
export function defensiveProblem(
  open: () => Hardenable & { close(): void } = () => new DatabaseSync(':memory:') as unknown as Hardenable & { close(): void }
): string | null {
  let connection: (Hardenable & { close(): void }) | undefined
  try {
    connection = open()
    hardenConnection(connection)

    connection.exec('CREATE TABLE probe (a)')
    connection.exec('PRAGMA writable_schema = ON')
    try {
      connection.exec("UPDATE sqlite_schema SET sql = 'CREATE TABLE probe (a, b)' WHERE name = 'probe'")
    } catch {
      // Refused, as it must be.
      return null
    }
    return refusal('This runtime’s SQLite did not go into defensive mode: its schema table can still be rewritten')
  } catch (error) {
    return error instanceof Error ? error.message : refusal('This runtime’s SQLite could not be put in defensive mode')
  } finally {
    try {
      connection?.close()
    } catch {}
  }
}
