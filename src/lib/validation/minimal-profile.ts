import { z } from 'zod'
import { toJurisdiction } from '@/lib/jurisdictions'

// One line of text: letters in any script, no control characters. A line
// break in a name would let it add lines to the letter.
const name = z
  .string()
  .transform((value) => value.trim().replace(/ {2,}/g, ' '))
  .pipe(
    z
      .string()
      .min(1, 'Required')
      .max(100, 'Use at most 100 characters')
      .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u, 'Use a single line of text')
  )

/**
 * The M1 profile form: name, one contact email, country and region.
 * Parsing yields what `saveMinimalProfile` stores.
 */
export const minimalProfileSchema = z
  .object({
    firstName: name,
    lastName: name,
    email: z
      .string()
      .transform((value) => value.trim())
      .pipe(z.email('Enter an email address').max(254, 'Use at most 254 characters')),
    country: z.string(),
    region: z.string(),
  })
  .transform((value, context) => {
    const jurisdiction = toJurisdiction(value.country, value.region)
    if (!jurisdiction) {
      context.addIssue({ code: 'custom', path: ['region'], message: 'Choose a state or territory' })
      return z.NEVER
    }
    return {
      firstName: value.firstName,
      lastName: value.lastName,
      email: value.email,
      jurisdiction,
    }
  })

export type MinimalProfileValues = z.infer<typeof minimalProfileSchema>
