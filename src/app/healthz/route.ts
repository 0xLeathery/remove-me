import { healthStatus } from '@/lib/health'

/**
 * Health check for a container supervisor or a person with `curl`.
 *
 *   200 { "status": "ok" }            the data directory is writable, SQLite works, the registry loads
 *   503 { "status": "unavailable" }   one of those failed (which one is in the server's log)
 *
 * - No session is needed, and the vault is not consulted: the answer is the
 *   same with no vault, a locked one or an unlocked one, and asking is not
 *   activity.
 * - Like every route it sits behind the Host check in `src/proxy.ts`.
 * - The checks write a scratch file, so they run at most once in 30 seconds;
 *   requests in between get the result that was kept (`healthStatus`). The
 *   answer itself is still never cached by a browser or a proxy.
 */
export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  const { failed, fresh } = healthStatus()
  // Names of checks only: nothing about the vault or its content. Once per
  // run of the checks, not once per request.
  if (fresh) for (const check of failed) console.error(`remove-me: health check failed: ${check}`)

  return Response.json(
    { status: failed.length === 0 ? 'ok' : 'unavailable' },
    { status: failed.length === 0 ? 200 : 503, headers: { 'cache-control': 'no-store' } }
  )
}
