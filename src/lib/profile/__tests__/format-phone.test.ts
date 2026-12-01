import { describe, expect, it } from 'vitest'
import { addressLines, addressOneLine, fullName } from '../format'
import { formatPhone, formatPhoneFor, toE164 } from '../phone'

describe('toE164', () => {
  it('reads an Australian mobile written the local way', () => {
    expect(toE164('0491 570 156', 'AU')).toBe('+61491570156')
    expect(toE164('0491570156', 'AU')).toBe('+61491570156')
    expect(toE164('(0491) 570-156', 'AU')).toBe('+61491570156')
  })

  it('reads an international number whatever the default country', () => {
    expect(toE164('+61 491 570 156', 'NZ')).toBe('+61491570156')
    expect(toE164('+61491570156', 'AU')).toBe('+61491570156')
  })

  it('uses the default country for a number with no prefix', () => {
    expect(toE164('021 555 0123', 'NZ')).toBe('+64215550123')
    expect(toE164('(07) 5550 1234', 'AU')).toBe('+61755501234')
  })

  it('rejects what is not a valid number', () => {
    for (const bad of ['0491 570 15', '04915701567', '12345', 'abc', '', '   ', '+61', '0491 570 156 ext 9 or so']) {
      expect(toE164(bad, 'AU'), bad).toBeNull()
    }
  })

  it('rejects a local number when the default country is not one it knows', () => {
    expect(toE164('0491 570 156', 'ZZ')).toBeNull()
    expect(toE164('0491 570 156', '')).toBeNull()
  })
})

describe('formatPhone', () => {
  it('spaces a stored number for reading', () => {
    expect(formatPhone('+61491570156')).toBe('+61 491 570 156')
  })

  it('returns anything else as it is', () => {
    expect(formatPhone('not a number')).toBe('not a number')
  })
})

describe('fullName', () => {
  it('joins the parts, leaving out a missing middle name', () => {
    expect(fullName({ firstName: 'Zebediah', lastName: 'Quartermaine' })).toBe('Zebediah Quartermaine')
    expect(fullName({ firstName: 'Zebediah', middleName: 'Orlando', lastName: 'Quartermaine' })).toBe(
      'Zebediah Orlando Quartermaine'
    )
    expect(fullName({ firstName: 'Zebediah', middleName: '', lastName: 'Quartermaine' })).toBe('Zebediah Quartermaine')
  })
})

describe('address formatting', () => {
  const home = {
    line1: '12 Banksia Street',
    locality: 'Paddington',
    region: 'QLD',
    postcode: '4064',
    country: 'AU',
    label: 'home',
  } as const

  it('writes an Australian address as on an envelope', () => {
    expect(addressLines(home)).toEqual(['12 Banksia Street', 'Paddington QLD 4064', 'Australia'])
    expect(addressOneLine(home)).toBe('12 Banksia Street, Paddington QLD 4064, Australia')
  })

  it('includes the second line, and copes with no region or postcode', () => {
    expect(
      addressLines({ line1: 'Flat 3', line2: '8 Kauri Road', locality: 'Auckland', country: 'NZ', label: 'previous' })
    ).toEqual(['Flat 3', '8 Kauri Road', 'Auckland', 'New Zealand'])
  })
})

describe('formatPhoneFor', () => {
  it('writes a number the local way for a form in its own country', () => {
    expect(formatPhoneFor('+61491570156', 'AU')).toBe('0491 570 156')
    expect(formatPhoneFor('+61755501234', 'AU')).toBe('(07) 5550 1234')
  })

  it('keeps the international form for a form in another country, and anything unparseable as it is', () => {
    expect(formatPhoneFor('+64215550123', 'AU')).toBe('+64 21 555 0123')
    expect(formatPhoneFor('not a number', 'AU')).toBe('not a number')
  })
})
