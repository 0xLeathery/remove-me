import { todayIso } from '@/lib/dates'
import { openBackup } from '@/lib/db/backup'
import { getVaultStatus } from '@/lib/vault'

/**
 * "Download backup": a consistent copy of the database file.
 *
 * Route handlers sit outside the layout, so the vault check is made here.
 * The session cookie is SameSite=Strict, so a link on another site cannot
 * trigger this download.
 *
 * The copy is streamed from a working file that has no name by the time
 * the answer starts (see `openBackup`): it is never whole in memory, and it
 * is gone when the download ends or is dropped.
 *
 * The answer names its length, but the length does not reach the browser:
 * Next.js (16.4, `server/send-response.js`) takes `content-length` off
 * every answer a route handler gives and sends the body in chunks. A
 * download that is cut off is still told from a whole one, because a
 * chunked body has its own end mark; the browser just cannot show how far
 * it has got. The header stays here for the day Next.js passes it on.
 */
export async function GET(): Promise<Response> {
  if ((await getVaultStatus()) !== 'unlocked') {
    return new Response('The vault is locked.', {
      status: 401,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  const copy = openBackup()
  return new Response(copy.stream, {
    status: 200,
    headers: {
      'content-type': 'application/vnd.sqlite3',
      'content-length': String(copy.size),
      'content-disposition': `attachment; filename="remove-me-backup-${todayIso()}.db"`,
      // `no-transform` keeps the server's own compression off this answer:
      // what goes over the wire is the file, byte for byte.
      'cache-control': 'no-store, no-transform',
      'x-content-type-options': 'nosniff',
    },
  })
}
