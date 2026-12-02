/**
 * How large a request body may be, by address. Applied in front of the
 * framework (`front.ts`), before a byte of the body is read; the restore
 * address counts its own upload a second time (`src/lib/db/restore.ts`).
 *
 * Nothing here touches the vault or the database, and it imports nothing:
 * the production server loads it before the framework.
 */

/** The one address that takes a large body: "Restore from a backup file". */
export const RESTORE_PATH = '/setup/restore'

/** The largest file a restore takes: 50 MB. A vault is a few hundred kilobytes. */
export const RESTORE_MAX_BYTES = 50 * 1024 * 1024

/**
 * The largest body any other address takes: 1 MB. It is the framework's own
 * limit for a form sent to a server action, so nothing that worked before
 * is refused by it. The app's largest form (a letter's wording with its
 * hidden fields) is a few tens of kilobytes.
 */
export const ORDINARY_MAX_BYTES = 1024 * 1024

/** What a restore larger than the cap is told, by the front and by the restore address alike. */
export const RESTORE_TOO_LARGE = 'That file is larger than 50 MB, which no backup of this app is. Nothing was restored.'

/**
 * The cap for one address.
 *
 * @param pathname the request's path as sent, without its query. Only the
 *   restore address in exactly its one form gets the large cap: with a
 *   trailing slash, another case or anything after it, it is an ordinary
 *   address.
 */
export function maxBodyBytes(pathname: string): number {
  return pathname === RESTORE_PATH ? RESTORE_MAX_BYTES : ORDINARY_MAX_BYTES
}
