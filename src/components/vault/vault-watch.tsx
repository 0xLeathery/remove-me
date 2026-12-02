'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import {
  announcePersonChanged,
  hasUnsavedWork,
  hidePage as hide,
  isPersonSwitching,
  noteDocumentLeaving,
  notePersonSwitching,
  noteVaultContentShown,
  onVaultCheckRequested,
  onVaultClosedElsewhere,
  readDocumentAgain,
} from './browser-state'
import { FramePersonContext } from './frame-person'

const STATUS_URL = '/vault/status'
/** Check this long after the moment the server said the idle lock is due. */
const AFTER_LIMIT_MS = 250
/** Longest gap between two checks, so a lock made somewhere else is noticed too. */
const LONGEST_WAIT_MS = 15_000
/** How long to wait for one answer. */
const ANSWER_TIMEOUT_MS = 2_500
/** After a check gets no answer, it is tried again this many times... */
const RETRIES = 3
/** ...this far apart: three retries take about ten seconds in all. */
const RETRY_GAP_MS = 3_000

type Answer =
  /**
   * The server confirms the session, with the time left before the idle
   * lock and the mark of whose profile the session works on now (`null`
   * when the answer carries none: then there is nothing to compare).
   */
  | { kind: 'unlocked'; leftMs: number; person: string | null }
  /** The server says the vault is not unlocked for this browser. */
  | { kind: 'locked' }
  /** No usable answer: the request failed, timed out, or came back as something else. */
  | { kind: 'none' }

/**
 * Asks the server how long this browser's session has left. Asking is not
 * activity (see `src/app/vault/status/route.ts`).
 */
async function askStatus(): Promise<Answer> {
  try {
    const response = await fetch(STATUS_URL, {
      cache: 'no-store',
      // Older browsers have no timeout helper; they wait for the browser's own limit.
      signal: 'timeout' in AbortSignal ? AbortSignal.timeout(ANSWER_TIMEOUT_MS) : undefined,
    })
    if (!response.ok) return { kind: 'none' }
    const answer = (await response.json()) as { state?: unknown; idleRemainingMs?: unknown; person?: unknown }
    if (answer.state === 'unlocked' && typeof answer.idleRemainingMs === 'number') {
      return {
        kind: 'unlocked',
        leftMs: answer.idleRemainingMs,
        person: typeof answer.person === 'string' ? answer.person : null,
      }
    }
    if (answer.state === 'locked') return { kind: 'locked' }
    return { kind: 'none' }
  } catch {
    return { kind: 'none' }
  }
}

/**
 * Wraps every screen behind the vault and takes it off the screen once the
 * vault is no longer unlocked for this browser:
 *
 * - A tab left open asks the server when the idle lock is due, checks again
 *   just after that moment, and leaves for /unlock when the server says the
 *   vault is locked.
 * - When a check gets no answer at all (the request fails or is slow), the
 *   page is hidden at once and the check is tried three more times over
 *   about ten seconds. If there is still no answer the page stays hidden
 *   behind a notice, and stays where it is: what has been typed is kept,
 *   and it comes back when the server answers "unlocked" again. It does not
 *   leave for /unlock, because with only the status check unreachable the
 *   unlock screen would send the tab straight back here, round and round.
 * - Back and Forward bring a screen back from the tab's memory without
 *   asking the server. The page is hidden first and shown again only when
 *   the server confirms the session.
 * - A lock in another tab of this browser triggers a check here at once.
 * - A household keeps several people in one vault and the session works on
 *   one of them. `person` is the mark of that choice as it was when the
 *   server rendered this page; every answer carries the mark as it is now.
 *   When they differ, someone switched person (in another tab, or this page
 *   came back with Back): the page shows a person the session no longer
 *   works on. It is hidden and read again from the server, which then
 *   shows the right person's page, or "not found" for a request that is
 *   someone else's. The mark is a random value; it names nobody.
 * - Between two checks, a link inside the app brings a page the server
 *   rendered just now under the frame (the header that names the person)
 *   this tab rendered earlier. `person` is handed down to every page, and
 *   a page whose own mark is another shows nothing and reads the document
 *   again (`PersonPage` in `src/components/profile/person-mark.tsx`): the
 *   header never names anyone but the person whose page is shown.
 *
 * Leaving is a full page load of /unlock, so the document that held the
 * data is thrown away (see `FreshDocument`).
 *
 * This is a second layer. The gate is on the server: `requireUnlocked()`
 * in every page and server action, and the idle limit enforced there.
 */
export function VaultWatch({
  person,
  children,
}: {
  /** The mark of whose profile the session worked on when the server rendered this page. */
  person: string
  children: React.ReactNode
}) {
  const [unreachable, setUnreachable] = useState(false)
  const checkNow = useRef<() => void>(() => {})
  const leaveNow = useRef<() => void>(() => {})
  const shownPerson = useRef(person)

  useEffect(() => {
    // A page for this choice of person is on the screen: a switch this tab
    // made has arrived. Other tabs may still show the person before.
    shownPerson.current = person
    notePersonSwitching(false)
    announcePersonChanged()
  }, [person])

  useEffect(() => {
    noteVaultContentShown()

    let timer: number | undefined
    let latestCheck = 0
    let stopped = false
    /** Checks in a row that got no answer. */
    let unanswered = 0
    // This tab's estimate of when the idle lock is due. The server decides.
    let lockDueAt = Number.POSITIVE_INFINITY

    const leave = () => {
      stopped = true
      window.clearTimeout(timer)
      hide(true)
      // Nothing typed can be saved any more: do not hold the page with a prompt.
      noteDocumentLeaving()
      window.location.replace('/unlock')
    }

    // The session works on someone else now: nothing here may stay on
    // the screen, and nothing typed here could be saved for them.
    const readAgain = () => {
      stopped = true
      window.clearTimeout(timer)
      readDocumentAgain()
    }

    const check = async () => {
      if (stopped) return
      const thisCheck = ++latestCheck
      window.clearTimeout(timer)

      const answer = await askStatus()
      // A later check is on its way: its answer is the one that counts.
      if (stopped || thisCheck !== latestCheck) return

      if (answer.kind === 'locked') return leave()

      if (answer.kind === 'none') {
        // Not known to be unlocked: off the screen until it is.
        hide(true)
        unanswered += 1
        if (unanswered > RETRIES) setUnreachable(true)
        timer = window.setTimeout(check, unanswered > RETRIES ? LONGEST_WAIT_MS : RETRY_GAP_MS)
        return
      }

      // Not while this tab's own switch is on its way: its new page is coming.
      if (answer.person !== null && answer.person !== shownPerson.current && !isPersonSwitching()) {
        return readAgain()
      }

      unanswered = 0
      setUnreachable(false)
      lockDueAt = Date.now() + answer.leftMs
      hide(false)
      timer = window.setTimeout(check, Math.min(answer.leftMs + AFTER_LIMIT_MS, LONGEST_WAIT_MS))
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

    checkNow.current = () => void check()
    leaveNow.current = leave

    window.addEventListener('popstate', checkWhileHidden)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    document.addEventListener('visibilitychange', onVisibilityChange)
    const stopListening = onVaultClosedElsewhere(() => void check())
    const stopRequests = onVaultCheckRequested(() => void check())
    void check()

    return () => {
      stopped = true
      window.clearTimeout(timer)
      window.removeEventListener('popstate', checkWhileHidden)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      stopListening()
      stopRequests()
      hide(false)
    }
  }, [])

  return (
    <>
      {/* Each page compares the mark it was rendered with against this one (`PersonPage`). */}
      <FramePersonContext value={person}>{children}</FramePersonContext>
      {unreachable &&
        createPortal(
          // Rendered beside the page, and exempt from the rule that hides it.
          <div
            data-vault-notice
            role="alertdialog"
            aria-labelledby="vault-notice-heading"
            aria-describedby="vault-notice-text"
            className="bg-background fixed inset-0 z-50 flex items-center justify-center p-6"
          >
            <div className="max-w-md">
              <h2 id="vault-notice-heading" className="text-xl font-semibold">
                Cannot reach the app
              </h2>
              <p id="vault-notice-text" className="text-muted-foreground mt-2 text-sm">
                This page could not check that the vault is still unlocked, so it has been hidden. It
                has not been closed: anything you typed is still here and comes back as soon as the
                app answers. Check that the app is running.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button type="button" onClick={() => checkNow.current()}>
                  Try again
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (
                      hasUnsavedWork() &&
                      !window.confirm('You have entries that are not saved. Leave this page and lose them?')
                    ) {
                      return
                    }
                    leaveNow.current()
                  }}
                >
                  Go to the unlock screen
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
