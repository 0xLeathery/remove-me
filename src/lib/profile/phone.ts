/**
 * Phone numbers are stored in E.164 (`+61491570156`): one spelling per
 * number, whatever the person typed.
 */
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js'

/**
 * Reads a number as a person in `defaultCountry` would write it
 * (`0491 570 156`), or in international form from anywhere (`+61 491 570 156`).
 *
 * @param defaultCountry ISO 3166-1 alpha-2; used when the number has no `+` prefix
 * @returns the number in E.164, or `null` when it is not a valid number
 */
export function toE164(input: string, defaultCountry: string): string | null {
  // Digits and the usual punctuation only: no extensions, no words.
  if (input.length > 30 || !/^[+\d\s().-]+$/.test(input)) return null
  let parsed
  try {
    parsed = parsePhoneNumberFromString(input, defaultCountry as CountryCode)
  } catch {
    return null
  }
  return parsed?.isValid() ? parsed.number : null
}

/** `+61491570156` → `+61 491 570 156`, for reading. Anything unparseable is returned as it is. */
export function formatPhone(e164: string): string {
  try {
    return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164
  } catch {
    return e164
  }
}

/**
 * A number as someone in `country` would type it into a form there:
 * `+61491570156` → `0491 570 156` for `AU`. A number from another country
 * stays in international form.
 */
export function formatPhoneFor(e164: string, country: string): string {
  try {
    const parsed = parsePhoneNumberFromString(e164)
    if (!parsed) return e164
    return parsed.country === country ? parsed.formatNational() : parsed.formatInternational()
  } catch {
    return e164
  }
}
