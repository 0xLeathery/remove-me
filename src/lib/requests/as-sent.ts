/**
 * Which of a letter's details are still in the text being sent.
 *
 * A letter is sealed with the list of details the template was given. The
 * person can then change the text by hand. When they record it as sent, the
 * record of what it disclosed keeps the details the letter still carried:
 * a detail they took out is not on the record, and so not in any later
 * complaint. The complaint's own list is held to the same rule when the
 * complaint is recorded as sent.
 *
 * The rule, detail by detail:
 *
 * - The **name** and the **contact email** always stay. They identify the
 *   sender: the letter is signed by this person and sent from that
 *   mailbox, however the text spells the name and whether or not it
 *   repeats the address. The text is not searched for them.
 * - An **address** is still carried when its first line and its postcode
 *   are both in the text, or, for an address with no postcode, its first
 *   line and the first word of its suburb, town or city. The country, the
 *   state or region, a second line, the commas and the line breaks do not
 *   decide it: taking ", Australia" off the line, adding a comma or
 *   wrapping the address over three lines leaves it on the record; taking
 *   the street line out removes it.
 *
 *   The first line is the address's own first line as the person entered
 *   it on their profile ("Unit 3, 7 Wattle Lane" is one first line), which
 *   a letter written since M4 seals with its list. A record written before
 *   holds the address on one line only, and its first line is then taken
 *   to be the text before the first comma ("Unit 3"), as it was.
 * - A **phone number** matches on its digits, in any usual spelling of
 *   the same number: with or without spaces and brackets, with `+` or `00`
 *   and the country code, or the way it is dialled inside its country.
 * - **Another email** matches on the address, whatever its capitals.
 * - A **former name** matches on its words in order, whatever the
 *   capitals and the kind of apostrophe or hyphen.
 *
 * In all of them, white space (line breaks included), capitals and
 * invisible characters never matter, and a value must stand on its own:
 * it is not found inside a longer word, number or email address.
 *
 * What the rule does not do:
 *
 * - It does not know a first line that was written another way. "3/7
 *   Wattle Lane" for "Unit 3, 7 Wattle Lane" is, to the rule, the address
 *   taken out: the words must be the same words in the same order.
 * - It does not notice a name the person deleted from the letter, or a
 *   contact email they changed by hand: those two always stay on the
 *   record, and so go into a complaint.
 * - A removed former name, like a removed address, counts as carried when
 *   a longer one that contains it stayed.
 * - It does not tell two details apart by where they are in the letter.
 *   When an address was taken out, and its first line and postcode are
 *   also part of a longer address that stayed, both stay on the record.
 * - It does not read new details out of an edited letter: something the
 *   person typed in themselves is in the text (which is kept) and not on
 *   the list.
 *
 * Pure: no server-only imports, nothing stored.
 */
import { parsePhoneNumberFromString } from 'libphonenumber-js'

/** A label and a value, as the list sealed with a letter holds them. */
interface Detail {
  label: string
  value: string
  /** An address's own first line, place and postcode, when the list holds them (letters written since M4). */
  address?: { line1: string; locality: string; postcode?: string }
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

/**
 * The words of a text: its letters and digits in lower case, with one
 * space wherever anything else stood. Commas, full stops, line breaks and
 * every kind of apostrophe, hyphen and dash are all just the gaps between
 * words, so `O'Malley-Ashgrove`, `O’Malley‑Ashgrove` and `o’malley –
 * ashgrove` are the same three words.
 */
function words(text: string): string {
  return plain(text)
    .toLowerCase()
    // Two apostrophes that Unicode files under letters (U+02BC, U+02BB) are gaps like the others.
    .replace(/[^\p{L}\p{M}\p{N}]+|[\u02BC\u02BB]+/gu, ' ')
    .replace(/ +/g, ' ')
    .trim()
}

/** Whether the words of `value`, in that order and whole, are among `textWords` (from `words`). */
function hasWords(textWords: string, value: string): boolean {
  const wanted = words(value)
  return wanted.length > 0 && ` ${textWords} `.includes(` ${wanted} `)
}

/** Not the tail or the head of a longer email address. A full stop that ends a sentence is allowed after it. */
function standsAloneAsEmail(text: string, start: number, end: number): boolean {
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

/** Whether the email address `value` is in `text` (both already flattened), not as part of a longer one. */
function emailAppears(text: string, value: string): boolean {
  if (value.length === 0) return false
  for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) {
    if (standsAloneAsEmail(text, at, at + value.length)) return true
  }
  return false
}

/**
 * What decides whether an address is still in a letter: its first line,
 * and its postcode or (without one) the first word of its place.
 *
 * The address is read from the one-line form the profile writes and the
 * list keeps (`addressOneLine`): `line 1[, line 2], suburb [state]
 * [postcode], country`. The postcode is whatever ends the place part and
 * has a digit in it (`4064`, `BS1 4DJ`).
 *
 * This reading is for a record that holds the address on one line only
 * (written before M4). It cannot know where a first line with a comma in
 * it ends, and takes the text before the first comma. A list that carries
 * the address's own fields is judged by those (`structuredKeys`).
 *
 * `null` when the value holds no first line.
 */
function addressKeys(value: string): { firstLine: string; place: string | null } | null {
  const parts = value
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter((part) => words(part).length > 0)
  if (parts.length === 0) return null

  // The last part is the country; the one before it is the place.
  const placePart = parts.length >= 3 ? parts[parts.length - 2] : parts.length === 2 ? parts[1] : null
  if (placePart === null) return { firstLine: parts[0], place: null }

  const tokens = placePart.split(/\s+/)
  const postcode: string[] = []
  while (tokens.length > 0 && /\p{N}/u.test(tokens[tokens.length - 1])) postcode.unshift(tokens.pop() as string)
  return { firstLine: parts[0], place: postcode.length > 0 ? postcode.join(' ') : (tokens[0] ?? null) }
}

/**
 * The same two keys from the address's own fields, for a detail that
 * carries them: the first line as the person entered it, commas and all,
 * and the postcode, or without one the first word of the suburb, town or
 * city. `null` when the fields hold no first line (then the one-line form
 * is read instead).
 */
function structuredKeys(address: NonNullable<Detail['address']>): { firstLine: string; place: string | null } | null {
  if (words(address.line1).length === 0) return null
  const postcode = address.postcode?.trim() ?? ''
  if (words(postcode).length > 0) return { firstLine: address.line1, place: postcode }
  const firstWord = words(address.locality).split(' ')[0]
  return { firstLine: address.line1, place: firstWord.length > 0 ? firstWord : null }
}

function addressAppears(detail: Detail, textWords: string): boolean {
  const keys = (detail.address && structuredKeys(detail.address)) ?? addressKeys(detail.value)
  if (!keys) return false
  return hasWords(textWords, keys.firstLine) && (keys.place === null || hasWords(textWords, keys.place))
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

/** The details that identify the sender. They stay on the record whatever the text says. */
const SENDER = new Set(['Name', 'Email'])

interface Searched {
  plain: string
  flat: string
  words: string
}

function detailAppears(detail: Detail, text: Searched): boolean {
  if (SENDER.has(detail.label)) return true
  switch (detail.label) {
    case 'Phone':
      return phonePatterns(plain(detail.value)).some((pattern) => pattern.test(text.plain))
    case 'Address':
      return addressAppears(detail, text.words)
    case 'Other email':
      return emailAppears(text.flat, flat(detail.value))
    default:
      // A former name.
      return hasWords(text.words, detail.value)
  }
}

/**
 * The details of `details` that the text being sent still carries, in the
 * same order. The name and the contact email are always among them (see
 * the rule at the top of this file).
 *
 * @param text everything that is sent: the subject and the body
 * @param details the list sealed with the letter when it was written
 */
export function stillDisclosed<T extends Detail>(text: string, details: readonly T[]): T[] {
  const searched = { plain: plain(text), flat: flat(text), words: words(text) }
  return details.filter((detail) => detailAppears(detail, searched))
}
