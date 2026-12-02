/**
 * The version of a request, as a page read it.
 *
 * Every write to a stored request is optimistic: it names the row as its
 * writer read it, and nothing is written when the row has changed since
 * (`writeRequest` in `src/lib/db/repositories/requests.ts`). For writes
 * that carry what a page shows (a letter's or a complaint's wording, "I've
 * sent it", "I've submitted it") the reader is the page, so the page sends
 * back the version it was rendered with:
 *
 *   page:    <LetterEditor version={versionOf(request)} ... />
 *   form:    <input type="hidden" name={VERSION_FIELD} value={version} />
 *   action:  const version = readVersion(formData)   // '' when the form has none: never a match
 *   domain:  if (!sameVersion(request, version)) return { ok: false, reason: 'changed_elsewhere' }
 *            ... writeRequest(vault, request, change)
 *
 * A second tab that still shows an older letter therefore cannot save or
 * send it: its version is no longer the row's.
 *
 * The version is the row's `updated_at`: a timestamp, nothing personal.
 * It never goes into an address.
 *
 * No server-only imports: the form field's name is used in the browser.
 */

/** The name of the form field a page sends its version in. */
export const VERSION_FIELD = 'version'

/** What a request's page sends back with a write. */
export function versionOf(request: { updatedAt: string }): string {
  return request.updatedAt
}

/**
 * Whether the request is still as the page read it.
 *
 * @param version what the page sent. `undefined` only from a caller on the
 *   server that read the row itself a moment ago and holds no page's copy
 *   (a test, or another server function); a server action must always give
 *   the page's version.
 */
export function sameVersion(request: { updatedAt: string }, version: string | undefined): boolean {
  return version === undefined || version === request.updatedAt
}

/**
 * The version a form carries. A form that carries none gives `''`, which
 * is no request's version: its write is refused like any other that comes
 * from an older page. Never `undefined`, so a server action cannot skip
 * the check by leaving the field out.
 */
export function readVersion(formData: FormData): string {
  const value = formData.get(VERSION_FIELD)
  return typeof value === 'string' && value.length <= 40 ? value : ''
}

/** The later of two versions of the same request (a page's own, and the one a save gave back). */
export function laterVersion(a: string, b: string | undefined): string {
  return b !== undefined && b > a ? b : a
}

/** What a page says when its write was refused because the request changed after the page read it. */
export const CHANGED_ELSEWHERE =
  'This request was changed somewhere else (another tab or window) after this page was opened. Nothing was saved here. Reload the page to see the request as it is now. Copy anything you typed first if you want to keep it.'

/**
 * The name of the form field in which the guided web-form page sends back
 * the stamp of the details it showed (`detailsStamp` in `disclosed.ts`).
 *
 * A web-form request has no letter: what it discloses is what the person
 * copies from that page into the broker's form, and it is recorded when
 * they press "I've submitted it". The request's own version does not move
 * when the profile is edited, so it cannot tell the page that its details
 * are out of date; the stamp can.
 */
export const DETAILS_FIELD = 'details'

/** The stamp a form carries, or `''` (which is no list's stamp) when it carries none. */
export function readDetailsStamp(formData: FormData): string {
  const value = formData.get(DETAILS_FIELD)
  return typeof value === 'string' && value.length <= 64 ? value : ''
}

/**
 * What the guided page says when "I've submitted it" was refused because
 * the details it showed are no longer the ones the request would record.
 */
export const DETAILS_CHANGED =
  'Your details changed after this page was opened, so what it showed is not what would be recorded. Nothing was recorded. Reload the page, check what you entered in their form against the details as they are now, then record it.'
