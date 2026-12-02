'use client'

import { createContext, useContext, useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { noteDocumentLeaving, readDocumentAgain } from '@/components/vault/browser-state'
import { FramePersonContext } from '@/components/vault/frame-person'
import { useHydrated } from '@/lib/use-hydrated'
import { PERSON_FIELD, isPersonChanged } from '@/lib/profile/mark'

/*
 * The browser's side of the person mark (`src/lib/profile/mark.ts`).
 *
 * A page that shows or changes a person's data wraps what it renders in
 * `PersonPage`, with the mark its guard returned. Every form below sends
 * that mark back (`PersonField`, or `usePersonMark` for an action called
 * with arguments), and the server writes only while it is still the
 * session's own. A form outside a `PersonPage` sends no mark and is
 * refused: forgetting the wrapper cannot write to the wrong person.
 *
 * `PersonPage` also holds the page to the frame it is shown in: a page
 * rendered for one person is not shown under a header that names another.
 *
 * The mark is a random value that names nobody. It is kept in memory and
 * in the page's own form fields, and nowhere else.
 */

const PersonMarkContext = createContext('')

/**
 * Whether this document was itself brought up by a reload a moment ago. A
 * page that still does not match its frame then does not reload again by
 * itself: it says so and leaves the reload to the person, so that a tab can
 * never reload round and round.
 */
function justReloaded(): boolean {
  if (typeof window === 'undefined') return false
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  return entry?.type === 'reload' && performance.now() < 10_000
}

/**
 * Gives the forms of one page the person mark the page was rendered with,
 * and keeps the page off the screen when the frame around it is another
 * person's.
 *
 * The frame (the header that names the person) is rendered once and kept
 * while links inside the app are followed; only the page is rendered
 * again. In a tab that has not yet noticed a switch made elsewhere, a
 * link would put the new person's page under a header that still names
 * the one before. So the page compares its own mark with the mark the
 * frame was rendered under: when they differ it renders nothing and reads
 * the whole document again, and the server then sends frame and page for
 * the same person. The header never names anyone but the person whose page
 * is shown.
 */
export function PersonPage({
  mark,
  children,
}: {
  /** The mark the page's guard returned (`requireProfile`, `requirePersonMark`). */
  mark: string
  children: React.ReactNode
}) {
  const frame = useContext(FramePersonContext)
  const hydrated = useHydrated()
  const otherPersonsFrame = frame !== null && frame !== mark
  // Decided once, at the moment the difference is seen.
  const stuck = useMemo(() => otherPersonsFrame && justReloaded(), [otherPersonsFrame])

  useEffect(() => {
    if (otherPersonsFrame && !stuck) readDocumentAgain()
  }, [otherPersonsFrame, stuck])

  if (otherPersonsFrame) {
    if (!hydrated || !stuck) return null
    return (
      <div role="alert" data-testid="person-frame-mismatch" className="max-w-xl text-sm">
        <p>
          This page is for another person in this vault than the one named above, so it is not
          shown. Reload to see the right one.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => {
            noteDocumentLeaving()
            window.location.reload()
          }}
        >
          Reload this page
        </Button>
      </div>
    )
  }
  return <PersonMarkContext value={mark}>{children}</PersonMarkContext>
}

/** The person mark of the page this component is on, for an action that takes it as an argument. */
export function usePersonMark(): string {
  return useContext(PersonMarkContext)
}

type Answer = { error?: string } | null | undefined

/**
 * Under a form's own message, when the server answered that the page was
 * for someone else (`PERSON_CHANGED`, which that message shows): the way
 * on. Reloading shows the person the session works on now. What was typed
 * here was for someone else and goes, as the message has just said, so
 * the "unsaved entries" prompt is not put in the way.
 */
export function PersonChangedReload({ answers }: { answers: readonly Answer[] }) {
  if (!answers.some(isPersonChanged)) return null
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-testid="person-changed"
      className="mt-2"
      onClick={() => {
        noteDocumentLeaving()
        window.location.reload()
      }}
    >
      Reload this page
    </Button>
  )
}

/**
 * The hidden field that carries the page's person mark: one inside every
 * form that posts to a server action for the person shown.
 *
 * @param answers the form's action states. When one of them is the answer
 *   "this page was for someone else", a button to reload the page is shown
 *   here, so put the field right after the form's own message.
 */
export function PersonField({ answers = [] }: { answers?: readonly Answer[] }) {
  const mark = usePersonMark()
  return (
    <>
      <input type="hidden" name={PERSON_FIELD} value={mark} />
      <PersonChangedReload answers={answers} />
    </>
  )
}
