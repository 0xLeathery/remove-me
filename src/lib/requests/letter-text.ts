/** The whole letter as one piece of text, as "Copy letter" gives it. */
export function letterText(subject: string, body: string): string {
  return `Subject: ${subject}\n\n${body}`
}

/**
 * Anything other than white space, separators, control and format
 * characters (a zero-width space, a byte-order mark, direction marks), and
 * the characters Unicode says are not displayed or that display as a blank.
 */
const VISIBLE = /[^\s\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u

/**
 * Whether there is anything in the text for a reader to see. A letter of
 * spaces, empty lines or invisible characters is as empty as one with
 * nothing in it. Invisible characters inside real text are not a problem.
 */
export function hasVisibleText(text: string): boolean {
  return VISIBLE.test(text)
}
