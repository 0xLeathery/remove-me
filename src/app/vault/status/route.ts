import { getSessionPerson, getSessionTimeLeftMs } from '@/lib/vault'

/**
 * What a page left open asks, to know when to leave for the unlock screen
 * (see `src/components/vault/vault-watch.tsx`).
 *
 *   { "state": "unlocked", "idleRemainingMs": 123456, "person": "…" }   to the browser that holds the session
 *   { "state": "locked" }                                               to everyone else, in every state
 *
 * - `person` is the mark of the session's current choice of person: a
 *   random value made again with every switch. A page that was rendered
 *   under another mark shows someone the session no longer works on, and
 *   reads itself again. It is not an ID and names nobody.
 * - Asking does not count as activity: it cannot keep the vault open.
 * - A caller without the session cannot tell a locked vault from one that
 *   is unlocked for someone else, or from no vault at all.
 * - This is a convenience for the browser, never the gate: pages and server
 *   actions check the vault themselves with `requireUnlocked()`.
 */
export async function GET(): Promise<Response> {
  const left = await getSessionTimeLeftMs()
  const person = left === null ? null : await getSessionPerson()
  const body =
    left === null || person === null
      ? { state: 'locked' }
      : { state: 'unlocked', idleRemainingMs: left, person: person.mark }
  return Response.json(body, { headers: { 'cache-control': 'no-store' } })
}
