'use client'

import { createContext, useContext } from 'react'
import { Button } from '@/components/ui/button'
import { noteDocumentLeaving } from '@/components/vault/browser-state'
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
 * The mark is a random value that names nobody. It is kept in memory and
 * in the page's own form fields, and nowhere else.
 */

const PersonMarkContext = createContext('')

/** Gives the forms of one page the person mark the page was rendered with. */
export function PersonPage({
  mark,
  children,
}: {
  /** The mark the page's guard returned (`requireProfile`, `requirePersonMark`). */
  mark: string
  children: React.ReactNode
}) {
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
