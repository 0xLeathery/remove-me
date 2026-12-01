/**
 * Tells the server that the person is typing, so that the idle lock does
 * not close the vault under a long edit that has not been saved yet. Used
 * by the letter editor, the onboarding wizard and the profile cards.
 *
 * Without this, only requests count as activity: a letter edited for
 * longer than the idle limit would be thrown away when the screen left for
 * the unlock page.
 *
 * The ping is an empty POST to `/vault/activity`. It is sent at most once a
 * minute (more often only when the idle limit is set shorter than three
 * minutes), and only when a key is actually pressed: a page left open with
 * nobody typing still locks.
 */
import { requestVaultCheck } from './browser-state'

const ACTIVITY_URL = '/vault/activity'
const LONGEST_GAP_MS = 60_000
const SHORTEST_GAP_MS = 1_000
const ANSWER_TIMEOUT_MS = 5_000

let lastPingAt = 0
let gapMs = LONGEST_GAP_MS
let inFlight = false

/** Call on every edit. Sends a ping when the last one is old enough. */
export function noteTyping(): void {
  const now = Date.now()
  if (inFlight || now - lastPingAt < gapMs) return
  lastPingAt = now
  inFlight = true

  void fetch(ACTIVITY_URL, {
    method: 'POST',
    cache: 'no-store',
    signal: 'timeout' in AbortSignal ? AbortSignal.timeout(ANSWER_TIMEOUT_MS) : undefined,
  })
    .then(async (response) => {
      if (!response.ok) return
      const answer = (await response.json()) as { state?: unknown; idleRemainingMs?: unknown }
      if (answer.state === 'unlocked' && typeof answer.idleRemainingMs === 'number') {
        // Just after a ping the time left is the whole idle limit. Three
        // pings fit into it, so one lost ping does not lock the vault.
        gapMs = Math.min(LONGEST_GAP_MS, Math.max(SHORTEST_GAP_MS, answer.idleRemainingMs / 3))
      } else {
        // The vault has closed while typing: let the watch deal with it.
        requestVaultCheck()
      }
    })
    .catch(() => {
      // No answer: the watch notices by itself (see `VaultWatch`).
    })
    .finally(() => {
      inFlight = false
    })
}
