/**
 * Validation for a person's details: the rules behind the onboarding
 * wizard, the profile cards and the server actions that save them. The
 * browser and the server run the same schemas; the server never trusts the
 * browser's result.
 *
 * Every schema takes what a form holds (strings as typed, '' for an empty
 * box) and gives what is stored (trimmed, phone numbers in E.164, empty
 * optional values as `undefined`).
 */
import { z } from 'zod'
import { countryName, isCountryCode } from '@/lib/countries'
import { regionsOf, toJurisdiction } from '@/lib/jurisdictions'
import { toE164 } from '@/lib/profile/phone'
import { ADDRESS_LABELS, PROFILE_LIMITS } from '@/lib/profile/types'

// One line of text: letters in any script, no control characters. A line
// break in a detail would let it add lines to a letter.
const ONE_LINE = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u
const NOT_ONE_LINE = 'Use a single line of text'

/** Trims the edges and collapses runs of spaces. Line breaks are left for the check to reject. */
function tidy(value: string): string {
  return value.replace(/^[ \t]+|[ \t]+$/g, '').replace(/ {2,}/g, ' ')
}

/** A required single line of at most `max` characters. */
function line(max: number, missing: string) {
  return z
    .string()
    .transform(tidy)
    .pipe(z.string().min(1, missing).max(max, `Use at most ${max} characters`).regex(ONE_LINE, NOT_ONE_LINE))
}

/** An optional single line: an empty box becomes `undefined`. */
function optionalLine(max: number) {
  return z
    .string()
    .transform(tidy)
    .pipe(z.string().max(max, `Use at most ${max} characters`).regex(ONE_LINE, NOT_ONE_LINE))
    .transform((value) => (value === '' ? undefined : value))
}

/** The ID of a row that is already stored. Absent for a row added in the form. */
const rowId = z.string().min(1).max(64).optional()

function withoutId<T extends { id?: string }>(value: T): T {
  if (value.id !== undefined) return value
  const copy = { ...value }
  delete copy.id
  return copy
}

export const nameSchema = z.object({
  firstName: line(100, 'Enter your first name'),
  middleName: optionalLine(100),
  lastName: line(100, 'Enter your last name'),
})

export const formerNamesSchema = z
  .array(
    z.object({ id: rowId, name: line(200, 'Enter the name, or remove this row') }).transform(withoutId)
  )
  .max(PROFILE_LIMITS.formerNames, `At most ${PROFILE_LIMITS.formerNames} former names`)
  .superRefine((names, context) => {
    const seen = new Set<string>()
    names.forEach((entry, index) => {
      const key = entry.name.toLowerCase()
      if (seen.has(key)) {
        context.addIssue({ code: 'custom', path: [index, 'name'], message: 'This name is listed twice' })
      }
      seen.add(key)
    })
  })

/** Country and state or territory, giving the code stored on the profile (`AU-QLD`). */
export const jurisdictionSchema = z
  .object({ country: z.string(), region: z.string() })
  .transform((value, context) => {
    const jurisdiction = toJurisdiction(value.country, value.region)
    if (!jurisdiction) {
      context.addIssue({ code: 'custom', path: ['region'], message: 'Choose a state or territory' })
      return z.NEVER
    }
    return { jurisdiction }
  })

const AU_REGIONS = new Set(regionsOf('AU').map((region) => region.code))

export const addressSchema = z
  .object({
    id: rowId,
    label: z.enum(ADDRESS_LABELS),
    line1: line(100, 'Enter the street address'),
    line2: optionalLine(100),
    locality: line(100, 'Enter the suburb, town or city'),
    region: optionalLine(100),
    // The length is checked below, where the country is known.
    postcode: optionalLine(100),
    country: z.string().refine(isCountryCode, 'Choose a country'),
  })
  .superRefine((address, context) => {
    if (address.country === 'AU') {
      if (!address.region || !AU_REGIONS.has(address.region)) {
        context.addIssue({ code: 'custom', path: ['region'], message: 'Choose a state or territory' })
      }
      if (!address.postcode || !/^\d{4}$/.test(address.postcode)) {
        context.addIssue({
          code: 'custom',
          path: ['postcode'],
          message: 'An Australian postcode has four digits',
        })
      }
    } else if (address.postcode && Array.from(address.postcode).length > 12) {
      context.addIssue({ code: 'custom', path: ['postcode'], message: 'Use at most 12 characters' })
    }
  })
  .transform(withoutId)

export const addressesSchema = z
  .array(addressSchema)
  .max(PROFILE_LIMITS.addresses, `At most ${PROFILE_LIMITS.addresses} addresses`)

/**
 * Phone numbers, stored in E.164.
 *
 * @param defaultCountry ISO 3166-1 alpha-2: the country a number written
 *   without `+` belongs to (the profile's country)
 */
export function phonesSchema(defaultCountry: string) {
  const invalid = `Enter a valid phone number. For a number outside ${countryName(defaultCountry)}, start with + and the country code`

  return z
    .array(
      z
        .object({
          id: rowId,
          number: z
            .string()
            .transform((value) => value.trim())
            .pipe(z.string().min(1, 'Enter a phone number, or remove this row'))
            .transform((value, context) => {
              const e164 = toE164(value, defaultCountry)
              if (!e164) {
                context.addIssue({ code: 'custom', message: invalid })
                return z.NEVER
              }
              return e164
            }),
        })
        .transform(withoutId)
    )
    .max(PROFILE_LIMITS.phones, `At most ${PROFILE_LIMITS.phones} phone numbers`)
    .superRefine((phones, context) => {
      const seen = new Set<string>()
      phones.forEach((phone, index) => {
        if (seen.has(phone.number)) {
          context.addIssue({ code: 'custom', path: [index, 'number'], message: 'This number is listed twice' })
        }
        seen.add(phone.number)
      })
    })
}

export const emailsSchema = z
  .array(
    z
      .object({
        id: rowId,
        address: z
          .string()
          .transform((value) => value.trim())
          .pipe(z.email('Enter an email address').max(254, 'Use at most 254 characters')),
        /** True for the one mailbox requests are sent from and replies come to. */
        isContact: z.boolean(),
      })
      .transform(withoutId)
  )
  .min(1, 'Add at least one email address')
  .max(PROFILE_LIMITS.emails, `At most ${PROFILE_LIMITS.emails} email addresses`)
  .superRefine((emails, context) => {
    const seen = new Set<string>()
    emails.forEach((email, index) => {
      const key = email.address.toLowerCase()
      if (seen.has(key)) {
        context.addIssue({ code: 'custom', path: [index, 'address'], message: 'This address is listed twice' })
      }
      seen.add(key)
    })
    if (emails.length > 0 && emails.filter((email) => email.isContact).length !== 1) {
      context.addIssue({ code: 'custom', path: [], message: 'Choose the address brokers should reply to' })
    }
  })

/**
 * Everything the onboarding wizard collects, checked in one go. Local phone
 * numbers are read as numbers of the country chosen in `place`.
 */
export const profileInputSchema = z
  .object({
    name: z.unknown(),
    formerNames: z.unknown(),
    place: z.object({ country: z.string(), region: z.string() }),
    addresses: z.unknown(),
    phones: z.unknown(),
    emails: z.unknown(),
  })
  .transform((value, context) => {
    const parts = {
      name: nameSchema.safeParse(value.name),
      formerNames: formerNamesSchema.safeParse(value.formerNames),
      place: jurisdictionSchema.safeParse(value.place),
      addresses: addressesSchema.safeParse(value.addresses),
      phones: phonesSchema(value.place.country).safeParse(value.phones),
      emails: emailsSchema.safeParse(value.emails),
    }

    for (const [section, result] of Object.entries(parts)) {
      for (const issue of result.error?.issues ?? []) {
        context.addIssue({ code: 'custom', path: [section, ...issue.path], message: issue.message })
      }
    }

    const { name, formerNames, place, addresses, phones, emails } = parts
    if (
      !name.success ||
      !formerNames.success ||
      !place.success ||
      !addresses.success ||
      !phones.success ||
      !emails.success
    ) {
      return z.NEVER
    }

    return {
      name: name.data,
      jurisdiction: place.data.jurisdiction,
      formerNames: formerNames.data,
      addresses: addresses.data,
      phones: phones.data,
      emails: emails.data,
    }
  })

export type NameValues = z.output<typeof nameSchema>
export type FormerNameValues = z.output<typeof formerNamesSchema>[number]
export type AddressValues = z.output<typeof addressSchema>
export type PhoneValues = z.output<ReturnType<typeof phonesSchema>>[number]
export type EmailValues = z.output<typeof emailsSchema>[number]
export type ProfileInputValues = z.output<typeof profileInputSchema>

/**
 * Turns a failed parse into messages by dotted path (`addresses.0.postcode`),
 * the form a server action returns for the form to show. The first message
 * for each path wins; a problem with a whole list has the path `''`.
 */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const issue of error.issues) {
    const path = issue.path.join('.')
    errors[path] ??= issue.message
  }
  return errors
}
