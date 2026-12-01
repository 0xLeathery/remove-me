import { getSessionTimeLeftMs, getVaultStatus } from '@/lib/vault'

/**
 * What the letter editor sends while the person is typing (see
 * `src/components/vault/activity.ts`), so that a long edit is not cut off
 * by the idle lock. It carries nothing: no text, no request ID.
 *
 *   { "state": "unlocked", "idleRemainingMs": 900000 }   to the browser that holds the session
 *   { "state": "locked" }                                to everyone else, in every state
 *
 * - For the browser that holds the session it counts as activity, like any
 *   page it loads. For anyone else it changes nothing and says nothing.
 * - POST only: the proxy refuses a POST from another site or another port
 *   (`src/lib/security/request-guard.ts`), so no other page can keep the
 *   vault open through it.
 */
export async function POST(): Promise<Response> {
  // Counts as activity when the request carries the session cookie.
  const status = await getVaultStatus()
  const left = status === 'unlocked' ? await getSessionTimeLeftMs() : null
  const body = left === null ? { state: 'locked' } : { state: 'unlocked', idleRemainingMs: left }
  return Response.json(body, { headers: { 'cache-control': 'no-store' } })
}
