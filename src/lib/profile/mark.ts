/**
 * The person mark, as pages and server actions pass it between them.
 *
 * A vault holds several people and a session works on one of them. Every
 * change of person gives the session a new mark: a random value that
 * names nobody (`src/lib/vault/core.ts`). A page is rendered with the mark
 * of the person it shows, and every form on it sends that mark back. The
 * server writes only when the mark it is sent is the session's own
 * (`src/lib/profile/guard.ts`), so a page that shows one person can never
 * write to another, however the two got out of step: a tab that has not
 * yet noticed a switch, a form left open across one, Back.
 *
 * This file has no server code: forms import the field's name and the
 * answer's wording from here.
 */

/** The form field that carries the mark. */
export const PERSON_FIELD = 'person'

/** The one answer to a write that came from a page rendered for someone else. Nothing was written. */
export const PERSON_CHANGED =
  'You switched to another person in this vault. This page was for someone else, so nothing was saved.'

/** Whether a server action answered that the page was for someone else (see `PERSON_CHANGED`). */
export function isPersonChanged(answer: { error?: string } | null | undefined): boolean {
  return answer?.error === PERSON_CHANGED
}
