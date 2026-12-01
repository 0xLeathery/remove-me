import { describe, expect, it } from 'vitest'
import { COUNTRIES, describeJurisdiction, regionsOf, splitJurisdiction, toJurisdiction } from '../jurisdictions'

describe('jurisdictions', () => {
  it('offers Australia with its eight states and territories', () => {
    expect(COUNTRIES.map((country) => country.code)).toEqual(['AU'])
    expect(regionsOf('AU').map((region) => region.code)).toEqual([
      'ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA',
    ])
    expect(regionsOf('AU').find((region) => region.code === 'QLD')?.name).toBe('Queensland')
    expect(regionsOf('NZ')).toEqual([])
  })

  it('joins a country and region into a code such as AU-QLD', () => {
    expect(toJurisdiction('AU', 'QLD')).toBe('AU-QLD')
    expect(toJurisdiction('AU', 'XX')).toBeNull()
    expect(toJurisdiction('NZ', 'AUK')).toBeNull()
  })

  it('splits a code again', () => {
    expect(splitJurisdiction('AU-QLD')).toEqual({ country: 'AU', region: 'QLD' })
    expect(splitJurisdiction('nonsense')).toBeNull()
  })

  it('describes a code in words', () => {
    expect(describeJurisdiction('AU-QLD')).toBe('Queensland, Australia')
    expect(describeJurisdiction('ZZ-1')).toBe('ZZ-1')
  })
})
