'use client'

import { useEffect, useRef } from 'react'
import { noteVaultContentShown, onVaultClosedElsewhere } from './browser-state'

const STATUS_URL = '/vault/status'
/** Check this long after the moment the server said the idle lock is due. */
const AFTER_LIMIT_MS = 250
/** Longest gap between two checks, so a lock made somewhere else is noticed too. */
const LONGEST_WAIT_MS = 15_000
/** No answer within this time is treated as locked. */
const ANSWER_TIMEOUT_MS = 5_000

/**
 * Asks the server how long this browser's session has left. Asking is not
 * activity (see `src/app/vault/status/route.ts`).
 *
 * @returns milliseconds until the idle lock, or `null` when the vault is not
 *   unlocked for this browser or the server could not say
 */
async function sessionTimeLeft(): Promise<number | null> {
  try {
    const response = await fetch(STATUS_URL, {
      cache: 'no-store',
      // Older browsers have no timeout helper; they wait for the browser's own limit.
      signal: 'timeout' in AbortSignal ? AbortSignal.timeout(ANSWER_TIMEOUT_MS) : undefined,
    })
    if (!response.ok) return null
    const answer = (await response.json()) as { state?: unknown; idleRemainingMs?: unknown }
    if (answer.state !== 'unlocked' || typeof answer.idleRemainingMs !== 'number') return null
    return answer.idleRemainingMs
  } catch {
    return null
  }
}

/**
 * Wraps every screen behind the vault and takes it off the screen once the
 * vault is no longer unlocked for this browser:
 *
 * - A tab left open asks the server when the idle lock is due, checks again
 *   just after that moment, and leaves for /unlock when the answer is no
 *   longer "unlocked". Any failure to get an answer counts as locked.
 * - Back and Forward bring a screen back from the tab's memory without
 *   asking the server. The content is hidden first and shown again only
 *   when the server confirms the session.
 * - A lock in another tab of this browser triggers a check here at once.
 *
 * Leaving is a full page load of /unlock, so the document that held the
 * data is thrown away (see `FreshDocument`).
 *
 * This is a second layer. The gate is on the server: `requireUnlocked()`
 * in every page and server action, and the idle limit enforced there.
 */
export function VaultWatch({ children }: { children: React.ReactNode }) {
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    noteVaultContentShown()

    let timer: number | undefined
    let latestCheck = 0
    let stopped = false
    // This tab's estimate of when the idle lock is due. The server decides.
    let lockDueAt = Number.POSITIVE_INFINITY

    const hide = (hidden: boolean) => {
      if (content.current) content.current.hidden = hidden
    }

    const leave = () => {
      stopped = true
      window.clearTimeout(timer)
      hide(true)
      window.location.replace('/unlock')
    }

    const check = async () => {
      if (stopped) return
      const thisCheck = ++latestCheck
      window.clearTimeout(timer)

      const left = await sessionTimeLeft()
      // A later check is on its way: its answer is the one that counts.
      if (stopped || thisCheck !== latestCheck) return
      if (left === null) return leave()

      lockDueAt = Date.now() + left
      hide(false)
      timer = window.setTimeout(check, Math.min(left + AFTER_LIMIT_MS, LONGEST_WAIT_MS))
    }

    const checkWhileHidden = () => {
      hide(true)
      void check()
    }

    // The tab comes back to the front: timers may have been held back meanwhile.
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() >= lockDueAt) hide(true)
      void check()
    }

    // The browser may keep a whole page to show again on Back. Put it away
    // blank, and check before showing it again.
    const onPageHide = () => hide(true)
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) checkWhileHidden()
    }

    window.addEventListener('popstate', checkWhileHidden)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    document.addEventListener('visibilitychange', onVisibilityChange)
    const stopListening = onVaultClosedElsewhere(() => void check())
    void check()

    return () => {
      stopped = true
      window.clearTimeout(timer)
      window.removeEventListener('popstate', checkWhileHidden)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      stopListening()
    }
  }, [])

  return <div ref={content}>{children}</div>
}
