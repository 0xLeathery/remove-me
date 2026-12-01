import { describe, expect, it } from 'vitest'
import {
  addressSchema,
  addressesSchema,
  emailsSchema,
  formerNamesSchema,
  jurisdictionSchema,
  nameSchema,
  phonesSchema,
  profileInputSchema,
} from '../profile'

const home = {
  label: 'home',
  line1: '12 Banksia Street',
  line2: '',
  locality: 'Paddington',
  region: 'QLD',
  postcode: '4064',
  country: 'AU',
}

function messages(result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  return (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}: ${issue.message}`)
}

describe('nameSchema', () => {
  it('accepts first and last name, with or without a middle name', () => {
    expect(nameSchema.parse({ firstName: 'Zebediah', middleName: '', lastName: 'Quartermaine' })).toEqual({
      firstName: 'Zebediah',
      middleName: undefined,
      lastName: 'Quartermaine',
    })
    expect(
      nameSchema.parse({ firstName: ' Zebediah ', middleName: ' Orlando  James ', lastName: 'Quartermaine' })
    ).toEqual({ firstName: 'Zebediah', middleName: 'Orlando James', lastName: 'Quartermaine' })
  })

  it('requires the first and last name', () => {
    expect(nameSchema.safeParse({ firstName: '  ', middleName: '', lastName: 'Quartermaine' }).success).toBe(false)
    expect(nameSchema.safeParse({ firstName: 'Zebediah', middleName: '', lastName: '' }).success).toBe(false)
  })

  it('rejects line breaks, which would let a name rewrite the letter', () => {
    for (const field of ['firstName', 'middleName', 'lastName'] as const) {
      const value = { firstName: 'Zebediah', middleName: '', lastName: 'Quartermaine', [field]: 'A\nPS: also' }
      expect(nameSchema.safeParse(value).success, field).toBe(false)
    }
  })

  it('rejects absurdly long values', () => {
    expect(
      nameSchema.safeParse({ firstName: 'a'.repeat(101), middleName: '', lastName: 'Quartermaine' }).success
    ).toBe(false)
  })
})

describe('formerNamesSchema', () => {
  it('accepts up to five, keeping the IDs of the ones already stored', () => {
    expect(formerNamesSchema.parse([{ id: 'abc', name: ' Zebediah  Ashgrove ' }, { name: 'Zeb Ashgrove' }])).toEqual([
      { id: 'abc', name: 'Zebediah Ashgrove' },
      { name: 'Zeb Ashgrove' },
    ])
    expect(formerNamesSchema.parse([])).toEqual([])
    const six = Array.from({ length: 6 }, (_, index) => ({ name: `Name ${index}` }))
    expect(messages(formerNamesSchema.safeParse(six))).toEqual([': At most 5 former names'])
  })

  it('rejects an empty row, a line break and the same name twice', () => {
    expect(formerNamesSchema.safeParse([{ name: ' ' }]).success).toBe(false)
    expect(formerNamesSchema.safeParse([{ name: 'Zebediah\nAshgrove' }]).success).toBe(false)
    expect(messages(formerNamesSchema.safeParse([{ name: 'Zebediah Ashgrove' }, { name: 'zebediah ashgrove' }]))).toEqual([
      '1.name: This name is listed twice',
    ])
  })
})

describe('jurisdictionSchema', () => {
  it('gives the code stored on the profile', () => {
    expect(jurisdictionSchema.parse({ country: 'AU', region: 'QLD' })).toEqual({ jurisdiction: 'AU-QLD' })
  })

  it('rejects a place the app has no rules for', () => {
    expect(messages(jurisdictionSchema.safeParse({ country: 'AU', region: '' }))).toEqual([
      'region: Choose a state or territory',
    ])
    expect(jurisdictionSchema.safeParse({ country: 'AU', region: 'XX' }).success).toBe(false)
    expect(jurisdictionSchema.safeParse({ country: 'NZ', region: 'AUK' }).success).toBe(false)
  })
})

describe('addressSchema, Australia', () => {
  it("accepts the persona's address", () => {
    expect(addressSchema.parse(home)).toEqual({
      label: 'home',
      line1: '12 Banksia Street',
      line2: undefined,
      locality: 'Paddington',
      region: 'QLD',
      postcode: '4064',
      country: 'AU',
    })
  })

  it('accepts every state and territory, and nothing else as the region', () => {
    for (const region of ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT']) {
      expect(addressSchema.safeParse({ ...home, region }).success, region).toBe(true)
    }
    for (const region of ['', 'Queensland', 'qld', 'XX', 'CA']) {
      expect(messages(addressSchema.safeParse({ ...home, region })), region).toEqual([
        'region: Choose a state or territory',
      ])
    }
  })

  it('requires a postcode of exactly four digits', () => {
    for (const postcode of ['40644', '406', '', '4O64', '4064-1', '40 64']) {
      expect(messages(addressSchema.safeParse({ ...home, postcode })), postcode).toEqual([
        'postcode: An Australian postcode has four digits',
      ])
    }
    expect(addressSchema.parse({ ...home, postcode: ' 0800 ' }).postcode).toBe('0800')
  })

  it('requires the first line and the suburb', () => {
    expect(messages(addressSchema.safeParse({ ...home, line1: ' ' }))).toEqual(['line1: Enter the street address'])
    expect(messages(addressSchema.safeParse({ ...home, locality: '' }))).toEqual([
      'locality: Enter the suburb, town or city',
    ])
  })
})

describe('addressSchema, other countries', () => {
  const auckland = {
    label: 'previous',
    line1: '8 Kauri Road',
    line2: 'Flat 3',
    locality: 'Auckland',
    region: 'Auckland Region',
    postcode: '1010',
    country: 'NZ',
  }

  it('takes the region and postcode as free text', () => {
    expect(addressSchema.parse(auckland)).toEqual(auckland)
    expect(addressSchema.parse({ ...auckland, region: 'Tāmaki Makaurau', postcode: 'SW1A 1AA' })).toMatchObject({
      region: 'Tāmaki Makaurau',
      postcode: 'SW1A 1AA',
    })
  })

  it('lets both be left out', () => {
    expect(addressSchema.parse({ ...auckland, region: '', postcode: ' ' })).toMatchObject({
      region: undefined,
      postcode: undefined,
    })
  })

  it('limits the postcode to 12 characters', () => {
    expect(addressSchema.safeParse({ ...auckland, postcode: '123456789012' }).success).toBe(true)
    expect(messages(addressSchema.safeParse({ ...auckland, postcode: '1234567890123' }))).toEqual([
      'postcode: Use at most 12 characters',
    ])
  })

  it('accepts only a country code from the list, and a known label', () => {
    expect(messages(addressSchema.safeParse({ ...auckland, country: 'ZZ' }))).toEqual(['country: Choose a country'])
    expect(addressSchema.safeParse({ ...auckland, country: 'New Zealand' }).success).toBe(false)
    expect(addressSchema.safeParse({ ...auckland, label: 'holiday' }).success).toBe(false)
  })

  it('rejects a line break in any line', () => {
    for (const field of ['line1', 'line2', 'locality', 'region', 'postcode'] as const) {
      expect(addressSchema.safeParse({ ...auckland, [field]: 'a\nb' }).success, field).toBe(false)
    }
  })
})

describe('addressesSchema', () => {
  it('accepts none, and up to five', () => {
    expect(addressesSchema.parse([])).toEqual([])
    expect(addressesSchema.safeParse(Array.from({ length: 5 }, () => home)).success).toBe(true)
    expect(messages(addressesSchema.safeParse(Array.from({ length: 6 }, () => home)))).toEqual([
      ': At most 5 addresses',
    ])
  })

  it('says which address and field is wrong', () => {
    expect(messages(addressesSchema.safeParse([home, { ...home, postcode: '40644' }]))).toEqual([
      '1.postcode: An Australian postcode has four digits',
    ])
  })
})

describe('phonesSchema', () => {
  it('stores the persona\'s mobile in E.164, using the country given for local numbers', () => {
    expect(phonesSchema('AU').parse([{ number: '0491 570 156' }])).toEqual([{ number: '+61491570156' }])
    expect(phonesSchema('AU').parse([{ id: 'p1', number: '+64 21 555 0123' }])).toEqual([
      { id: 'p1', number: '+64215550123' },
    ])
  })

  it('rejects an invalid number, an empty row and the same number twice', () => {
    expect(messages(phonesSchema('AU').safeParse([{ number: '0491 570 15' }]))).toEqual([
      '0.number: Enter a valid phone number. For a number outside Australia, start with + and the country code',
    ])
    expect(messages(phonesSchema('AU').safeParse([{ number: '' }]))).toEqual([
      '0.number: Enter a phone number, or remove this row',
    ])
    expect(
      messages(phonesSchema('AU').safeParse([{ number: '0491 570 156' }, { number: '+61 491 570 156' }]))
    ).toEqual(['1.number: This number is listed twice'])
  })

  it('accepts none, and up to three', () => {
    expect(phonesSchema('AU').parse([])).toEqual([])
    const four = ['0491 570 156', '0491 570 157', '0491 570 158', '0491 570 159'].map((number) => ({ number }))
    expect(messages(phonesSchema('AU').safeParse(four))).toEqual([': At most 3 phone numbers'])
  })
})

describe('emailsSchema', () => {
  const contact = { address: 'zeb.quartermaine@example.test', isContact: true }
  const old = { address: 'zq.old@example.test', isContact: false }

  it('accepts one to three, one of them the contact mailbox', () => {
    expect(emailsSchema.parse([contact])).toEqual([contact])
    expect(emailsSchema.parse([{ id: 'e1', ...old }, { ...contact, address: '  zeb.quartermaine@example.test ' }])).toEqual([
      { id: 'e1', ...old },
      contact,
    ])
  })

  it('requires at least one address', () => {
    expect(messages(emailsSchema.safeParse([]))).toEqual([': Add at least one email address'])
  })

  it('requires exactly one contact mailbox', () => {
    expect(messages(emailsSchema.safeParse([old]))).toEqual([
      ': Choose the address brokers should reply to',
    ])
    expect(messages(emailsSchema.safeParse([contact, { ...old, isContact: true }]))).toEqual([
      ': Choose the address brokers should reply to',
    ])
  })

  it('rejects what is not an email address, the same address twice and more than three', () => {
    expect(messages(emailsSchema.safeParse([{ address: 'not-an-email', isContact: true }]))).toEqual([
      '0.address: Enter an email address',
    ])
    expect(messages(emailsSchema.safeParse([contact, { address: 'ZEB.Quartermaine@example.test', isContact: false }]))).toEqual([
      '1.address: This address is listed twice',
    ])
    const four = [contact, old, { address: 'a@example.test', isContact: false }, { address: 'b@example.test', isContact: false }]
    expect(messages(emailsSchema.safeParse(four))).toEqual([': At most 3 email addresses'])
  })
})

describe('profileInputSchema (what the onboarding wizard saves)', () => {
  const input = {
    name: { firstName: 'Zebediah', middleName: '', lastName: 'Quartermaine' },
    formerNames: [{ name: 'Zebediah Ashgrove' }],
    place: { country: 'AU', region: 'QLD' },
    addresses: [home],
    phones: [{ number: '0491 570 156' }],
    emails: [
      { address: 'zeb.quartermaine@example.test', isContact: true },
      { address: 'zq.old@example.test', isContact: false },
    ],
  }

  it('turns the wizard\'s entries into what is stored', () => {
    expect(profileInputSchema.parse(input)).toEqual({
      name: { firstName: 'Zebediah', middleName: undefined, lastName: 'Quartermaine' },
      jurisdiction: 'AU-QLD',
      formerNames: [{ name: 'Zebediah Ashgrove' }],
      addresses: [{ ...home, line2: undefined }],
      phones: [{ number: '+61491570156' }],
      emails: input.emails,
    })
  })

  it('reads local phone numbers as numbers of the country chosen', () => {
    expect(messages(profileInputSchema.safeParse({ ...input, phones: [{ number: '09 555 0123' }] }))).toEqual([
      'phones.0.number: Enter a valid phone number. For a number outside Australia, start with + and the country code',
    ])
  })

  it('reports every problem with its path', () => {
    const result = profileInputSchema.safeParse({
      ...input,
      name: { ...input.name, lastName: '' },
      place: { country: 'AU', region: '' },
      addresses: [{ ...home, postcode: '40644' }],
      emails: [],
    })
    expect(messages(result).sort()).toEqual(
      [
        'name.lastName: Enter your last name',
        'place.region: Choose a state or territory',
        'addresses.0.postcode: An Australian postcode has four digits',
        'emails: Add at least one email address',
      ].sort()
    )
  })
})
