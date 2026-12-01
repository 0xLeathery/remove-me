import { describe, expect, it } from 'vitest'
import { minimalProfileSchema } from '../minimal-profile'

const valid = {
  firstName: 'Zebediah',
  lastName: 'Quartermaine',
  email: 'zeb.quartermaine@example.test',
  country: 'AU',
  region: 'QLD',
}

describe('minimalProfileSchema', () => {
  it('accepts the persona and gives the jurisdiction code', () => {
    const result = minimalProfileSchema.safeParse(valid)
    expect(result.success).toBe(true)
    expect(result.data).toEqual({
      firstName: 'Zebediah',
      lastName: 'Quartermaine',
      email: 'zeb.quartermaine@example.test',
      jurisdiction: 'AU-QLD',
    })
  })

  it('trims the edges and collapses runs of spaces in names', () => {
    const result = minimalProfileSchema.safeParse({ ...valid, firstName: '  Mary   Jane ', email: ' zq@example.test ' })
    expect(result.data).toMatchObject({ firstName: 'Mary Jane', email: 'zq@example.test' })
  })

  it('requires both names and a real-looking email', () => {
    expect(minimalProfileSchema.safeParse({ ...valid, firstName: '   ' }).success).toBe(false)
    expect(minimalProfileSchema.safeParse({ ...valid, lastName: '' }).success).toBe(false)
    expect(minimalProfileSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(false)
  })

  it('rejects line breaks, which would let a name rewrite the letter', () => {
    expect(minimalProfileSchema.safeParse({ ...valid, lastName: 'Quartermaine\n\nPS: also' }).success).toBe(false)
  })

  it('rejects a place the app does not know', () => {
    expect(minimalProfileSchema.safeParse({ ...valid, region: 'XX' }).success).toBe(false)
    expect(minimalProfileSchema.safeParse({ ...valid, country: 'NZ' }).success).toBe(false)
  })

  it('rejects absurdly long values', () => {
    expect(minimalProfileSchema.safeParse({ ...valid, firstName: 'a'.repeat(101) }).success).toBe(false)
  })
})
