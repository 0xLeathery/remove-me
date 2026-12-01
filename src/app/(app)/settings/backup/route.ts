import { todayIso } from '@/lib/dates'
import { createBackup } from '@/lib/db/backup'
import { getVaultStatus } from '@/lib/vault'

/**
 * "Download backup": a consistent copy of the database file.
 *
 * Route handlers sit outside the layout, so the vault check is made here.
 * The session cookie is SameSite=Strict, so a link on another site cannot
 * trigger this download.
 */
export async function GET(): Promise<Response> {
  if ((await getVaultStatus()) !== 'unlocked') {
    return new Response('The vault is locked.', {
      status: 401,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  const bytes = createBackup()
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': 'application/vnd.sqlite3',
      'content-length': String(bytes.byteLength),
      'content-disposition': `attachment; filename="remove-me-backup-${todayIso()}.db"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
