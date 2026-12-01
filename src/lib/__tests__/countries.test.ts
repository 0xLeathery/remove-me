import { describe, expect, it } from 'vitest'
import { COUNTRY_CODES, countryName, countryOptions, isCountryCode } from '../countries'

describe('countries', () => {
  it('lists the 249 ISO 3166-1 alpha-2 codes, each once, in order', () => {
    expect(COUNTRY_CODES).toHaveLength(249)
    expect(new Set(COUNTRY_CODES).size).toBe(249)
    expect([...COUNTRY_CODES].sort()).toEqual([...COUNTRY_CODES])
    for (const code of COUNTRY_CODES) expect(code).toMatch(/^[A-Z]{2}$/)
  })

  it('knows a code from something that only looks like one', () => {
    expect(isCountryCode('AU')).toBe(true)
    expect(isCountryCode('NZ')).toBe(true)
    expect(isCountryCode('au')).toBe(false)
    expect(isCountryCode('ZZ')).toBe(false)
    expect(isCountryCode('AUS')).toBe(false)
    expect(isCountryCode('')).toBe(false)
  })

  it('takes every name from Intl.DisplayNames', () => {
    expect(countryName('AU')).toBe('Australia')
    expect(countryName('NZ')).toBe('New Zealand')
    for (const code of COUNTRY_CODES) {
      const name = countryName(code)
      expect(name, code).not.toBe(code)
      expect(name.length, code).toBeGreaterThan(2)
    }
  })

  it('returns an unknown code as it is', () => {
    expect(countryName('ZZ')).toBe('ZZ')
    expect(countryName('not a code')).toBe('not a code')
  })

  it('offers the countries by name', () => {
    const options = countryOptions()
    expect(options).toHaveLength(249)
    expect(options.find((option) => option.code === 'AU')).toEqual({ code: 'AU', name: 'Australia' })
    const names = options.map((option) => option.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en-AU')))
  })
})
