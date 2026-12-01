/**
 * The shapes of a person's details as the app holds them once opened from
 * the vault. Shared by the server (repositories, actions) and the browser
 * (wizard, profile cards). Limits and validation: `@/lib/validation/profile`.
 */

export const ADDRESS_LABELS = ['home', 'work', 'previous', 'other'] as const
export type AddressLabel = (typeof ADDRESS_LABELS)[number]

export interface Address {
  line1: string
  line2?: string
  /** Suburb, town or city. */
  locality: string
  /** For `AU` a state or territory code such as `QLD`; elsewhere free text, or absent. */
  region?: string
  /** For `AU` four digits; elsewhere free text of at most 12 characters, or absent. */
  postcode?: string
  /** ISO 3166-1 alpha-2, for example `AU`. */
  country: string
  label: AddressLabel
}

export interface ProfileName {
  firstName: string
  middleName?: string
  lastName: string
}

/** How many people (profiles) one vault holds at most. */
export const MAX_PROFILES = 8

/** How many of each detail a profile may hold. */
export const PROFILE_LIMITS = {
  addresses: 5,
  phones: 3,
  emails: 3,
  formerNames: 5,
} as const

/**
 * What a server action that saves profile details answers. `fieldErrors`
 * maps a dotted path in the submitted value (`addresses.0.postcode`, or `''`
 * for the list as a whole) to the message to show there.
 */
export type SaveResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> }
