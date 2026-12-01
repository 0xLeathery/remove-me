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
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
