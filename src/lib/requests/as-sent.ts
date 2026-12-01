/**
 * Which of a letter's details are still in the text being sent.
 *
 * A letter is sealed with the list of details the template was given. The
 * person can then change the text by hand. When they record it as sent, the
 * record of what it disclosed keeps only the details whose value is still
 * in the text: a detail they took out is not on the record, and so not in
 * any later complaint. The complaint's own list is held to the same rule
 * when the complaint is recorded as sent.
 *
 * What counts as "still there":
 *
 * - White space (line breaks included), capitals and invisible characters
 *   never matter: a wrapped line is the same line.
 * - A value must stand on its own: it is not found inside a longer word,
 *   number or email address.
 * - An address is there when each of its parts (as the letter lists them,
 *   between commas) is there. The labels (`Address:`) do not matter.
 * - A phone number is there in any usual spelling of the same number: with
 *   or without spaces and brackets, with `+` or `00` and the country code,
 *   or the way it is dialled inside its country.
 *
 * The app does not read new details out of an edited letter: something
 * the person typed in themselves is in the text (which is kept) and not on
 * the list.
 *
 * Pure: no server-only imports, nothing stored.
 */
import { parsePhoneNumberFromString } from 'libphonenumber-js'

/** A label and a value, as the list sealed with a letter holds them. */
interface Detail {
  label: string
  value: string
}

/** Unicode spellings made one, invisible characters taken out. Line breaks stay. */
function plain(text: string): string {
  return text.normalize('NFKC').replace(/[\p{Cf}]/gu, '')
}

/** The same with every run of white space as one space, in lower case. */
function flat(text: string): string {
  return plain(text)
    .replace(/[\s\p{Z}]+/gu, ' ')
    .trim()
    .toLowerCase()
}

const WORD_CHARACTER = /[\p{L}\p{N}]/u
const EMAIL_CHARACTER = /[\p{L}\p{N}._%+@-]/u

type Boundary = (text: string, start: number, end: number) => boolean

/** Not inside a longer word or number. */
const standsAlone: Boundary = (text, start, end) =>
  !(start > 0 && WORD_CHARACTER.test(text[start - 1])) && !(end < text.length && WORD_CHARACTER.test(text[end]))

/** Not the tail or the head of a longer email address. A full stop that ends a sentence is allowed after it. */
const standsAloneAsEmail: Boundary = (text, start, end) => {
  if (start > 0 && EMAIL_CHARACTER.test(text[start - 1])) return false
  const next = text[end]
  if (next === undefined) return true
  if (WORD_CHARACTER.test(next) || next === '@') return false
  if (next === '.' || next === '-' || next === '_') {
    const after = text[end + 1]
    return after === undefined || !WORD_CHARACTER.test(after)
  }
  return true
}

/** Whether `value` is in `text` (both already flattened) at a place where it stands on its own. */
function appears(text: string, value: string, boundary: Boundary): boolean {
  if (value.length === 0) return false
  for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) {
    if (boundary(text, at, at + value.length)) return true
  }
  return false
}

/** Between the digits of a phone number: spaces, line breaks, brackets, dots, hyphens. */
const BETWEEN_DIGITS = '[\\s().\\-]*'
/** Not straight after a `+` or another digit on the same line, and not followed by a digit. */
const NUMBER_STARTS = '(?<![+\\d][ \\t().\\-]*)'
const NUMBER_ENDS = '(?!\\d)'

function spelled(digits: string): string {
  return digits.split('').join(BETWEEN_DIGITS)
}

/** The spellings of one phone number, as patterns. Empty when the value has no digits. */
function phonePatterns(value: string): RegExp[] {
  const sources: string[] = []
  let parsed
  try {
    parsed = parsePhoneNumberFromString(value)
  } catch {
    parsed = undefined
  }
  if (parsed) {
    const country = String(parsed.countryCallingCode)
    const national = String(parsed.nationalNumber)
    // International: `+61 ...`, `0061 ...`, `61 ...`.
    sources.push(`(?:\\+|00${BETWEEN_DIGITS})?${spelled(country)}${BETWEEN_DIGITS}${spelled(national)}`)
    // As dialled at home, with the trunk `0` most countries use, or without.
    sources.push(`0${BETWEEN_DIGITS}${spelled(national)}`)
    sources.push(spelled(national))
  } else {
    const digits = value.replace(/\D/g, '')
    if (digits.length > 0) sources.push(`\\+?${spelled(digits)}`)
  }
  return sources.map((source) => new RegExp(`${NUMBER_STARTS}${source}${NUMBER_ENDS}`, 'u'))
}

function detailAppears(detail: Detail, text: { plain: string; flat: string }): boolean {
  switch (detail.label) {
    case 'Phone':
      return phonePatterns(plain(detail.value)).some((pattern) => pattern.test(text.plain))
    case 'Address': {
      const parts = detail.value
        .split(/[,\n]/)
        .map(flat)
        .filter((part) => part.length > 0)
      return parts.length > 0 && parts.every((part) => appears(text.flat, part, standsAlone))
    }
    case 'Email':
    case 'Other email':
      return appears(text.flat, flat(detail.value), standsAloneAsEmail)
    default:
      return appears(text.flat, flat(detail.value), standsAlone)
  }
}

/**
 * The details of `details` whose value still appears in `text`, in the
 * same order.
 *
 * @param text everything that is sent: the subject and the body
 * @param details the list sealed with the letter when it was written
 */
export function stillDisclosed<T extends Detail>(text: string, details: readonly T[]): T[] {
  const searched = { plain: plain(text), flat: flat(text) }
  return details.filter((detail) => detailAppears(detail, searched))
}
