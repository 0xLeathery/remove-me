import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import {
  BROKER_FIELDS,
  UNCHECKED_DETAILS,
  UNVERIFIED_FIELDS,
  brokerSchema,
  isVerified,
  offeredChannels,
  rulePackSchema,
} from '../schema'

const broker = {
  slug: 'example-broker',
  name: 'Example Broker',
  domains: ['example.test'],
  category: 'marketing',
  jurisdictions: ['AU'],
  channels: [{ type: 'post', address: 'PO Box 1\nSOMEWHERE QLD 4000\n' }],
  honours: ['stop_marketing'],
  limits: [],
  verification: {
    status: 'verified',
    last_verified: '2026-12-01',
    source_url: 'https://example.test/privacy',
    method: 'Read by a person.',
  },
}

describe('brokerSchema', () => {
  it('accepts a complete entry', () => {
    expect(brokerSchema.safeParse(broker).success).toBe(true)
  })

  it('accepts the three channel types', () => {
    const channels = [
      { type: 'post', address: 'PO Box 1' },
      {
        type: 'web_form',
        url: 'https://example.test/opt-out',
        form_fields: [{ label: 'Email', value: 'email', required: true }],
      },
      { type: 'email', address: 'privacy@example.test' },
    ]
    expect(brokerSchema.safeParse({ ...broker, channels }).success).toBe(true)
  })

  it('accepts a post channel with an address outside Australia', () => {
    const channels = [{ type: 'post', address: 'Example Ltd\n1 Example Road\nLondon EC1A 1AA\nUnited Kingdom' }]
    expect(brokerSchema.safeParse({ ...broker, channels }).success).toBe(true)
  })

  it('requires a source URL and a verification date', () => {
    for (const missing of ['source_url', 'last_verified'] as const) {
      const verification: Record<string, string> = { ...broker.verification }
      delete verification[missing]
      expect(brokerSchema.safeParse({ ...broker, verification }).success, missing).toBe(false)
    }
    const badDate = { ...broker.verification, last_verified: '1 December 2026' }
    expect(brokerSchema.safeParse({ ...broker, verification: badDate }).success).toBe(false)
  })

  it('rejects a source or form link that is not https', () => {
    const verification = { ...broker.verification, source_url: 'http://example.test/privacy' }
    expect(brokerSchema.safeParse({ ...broker, verification }).success).toBe(false)
    const channels = [{ type: 'web_form', url: 'javascript:alert(1)' }]
    expect(brokerSchema.safeParse({ ...broker, channels }).success).toBe(false)
  })

  it('rejects an entry with no channel, an unknown channel type or an unknown field', () => {
    expect(brokerSchema.safeParse({ ...broker, channels: [] }).success).toBe(false)
    expect(brokerSchema.safeParse({ ...broker, channels: [{ type: 'fax', number: '1' }] }).success).toBe(false)
    expect(brokerSchema.safeParse({ ...broker, privacy_email: 'privacy@example.test' }).success).toBe(false)
  })

  it('rejects a slug that is not lower-case words joined by hyphens', () => {
    for (const slug of ['Example', 'example broker', '../etc', '']) {
      expect(brokerSchema.safeParse({ ...broker, slug }).success, slug).toBe(false)
    }
  })

  it('rejects a request kind it does not know', () => {
    expect(brokerSchema.safeParse({ ...broker, honours: ['deletion'] }).success).toBe(false)
  })
})

describe('web-form fields', () => {
  const form = (form_fields?: unknown) => ({
    ...broker,
    channels: [{ type: 'web_form', url: 'https://example.test/opt-out', ...(form_fields === undefined ? {} : { form_fields }) }],
  })

  it('maps each field of the form to one of the person\'s details, or to none', () => {
    const fields = ['first_name', 'last_name', 'full_name', 'email', 'phone', 'address', 'none'].map((value) => ({
      label: `Field for ${value}`,
      value,
    }))
    const parsed = brokerSchema.parse(form(fields))
    const channel = parsed.channels[0]
    if (channel.type !== 'web_form') throw new Error('not a web form')
    expect(channel.form_fields?.map((field) => field.value)).toEqual([
      'first_name',
      'last_name',
      'full_name',
      'email',
      'phone',
      'address',
      'none',
    ])
    // A field is optional unless the entry says the form requires it.
    expect(channel.form_fields?.every((field) => field.required === false)).toBe(true)
  })

  it('knows the parts a form may ask for one by one: a middle name, the country, and the address in pieces', () => {
    const form_fields = [
      { label: 'Middle name', value: 'middle_name' },
      { label: 'Country', value: 'country', required: true },
      { label: 'Street address', value: 'address_line1', required: true },
      { label: 'Apartment or unit', value: 'address_line2' },
      { label: 'Suburb', value: 'locality', required: true },
      { label: 'State', value: 'region' },
      { label: 'Postcode', value: 'postcode' },
      { label: 'Whole address', value: 'address' },
    ]
    const parsed = brokerSchema.safeParse({
      ...broker,
      channels: [{ type: 'web_form', url: 'https://example.test/opt-out', form_fields }],
    })
    expect(parsed.success).toBe(true)
    for (const value of ['date_of_birth', 'street', 'state', 'zip']) {
      expect(
        brokerSchema.safeParse({
          ...broker,
          channels: [{ type: 'web_form', url: 'https://example.test/opt-out', form_fields: [{ label: 'X', value }] }],
        }).success,
        value
      ).toBe(false)
    }
  })

  it('lets a web form be listed before its fields have been read', () => {
    const parsed = brokerSchema.parse(form())
    const channel = parsed.channels[0]
    if (channel.type !== 'web_form') throw new Error('not a web form')
    expect(channel.form_fields).toBeUndefined()
  })

  it('rejects a field list that is empty, a bare label, an unknown mapping or an unknown key', () => {
    expect(brokerSchema.safeParse(form([])).success).toBe(false)
    expect(brokerSchema.safeParse(form(['Email (required)'])).success).toBe(false)
    expect(brokerSchema.safeParse(form([{ label: 'Tax file number', value: 'tfn' }])).success).toBe(false)
    expect(brokerSchema.safeParse(form([{ label: 'Email', value: 'email', prefill: 'x' }])).success).toBe(false)
    expect(brokerSchema.safeParse(form([{ label: 'Email', value: 'email', required: 'yes' }])).success).toBe(false)
  })
})

describe('which kinds of request a channel takes', () => {
  const honours = ['stop_marketing', 'access', 'correction']
  const optOut = { type: 'web_form', url: 'https://example.test/opt-out', kinds: ['stop_marketing'] }
  const email = { type: 'email', address: 'privacy@example.test', kinds: ['access', 'correction'] }
  const post = { type: 'post', address: 'PO Box 1', kinds: ['access'] }
  const parse = (channels: unknown[], kinds: string[] = honours) => brokerSchema.safeParse({ ...broker, honours: kinds, channels })
  const messages = (channels: unknown[], kinds: string[] = honours) => {
    const result = parse(channels, kinds)
    return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
  }

  it('lets any channel say which of the kinds the entry honours it takes', () => {
    const parsed = parse([optOut, email, post])
    expect(parsed.success).toBe(true)
    expect(parsed.data?.channels.map((channel) => channel.kinds)).toEqual([['stop_marketing'], ['access', 'correction'], ['access']])
  })

  it('takes a channel that names none to take every kind the entry honours, as before', () => {
    const parsed = parse([{ type: 'email', address: 'privacy@example.test' }])
    expect(parsed.success).toBe(true)
    expect(parsed.data?.channels[0].kinds).toBeUndefined()
  })

  it('refuses a kind the entry does not honour, a kind it does not know, an empty list and the same kind twice', () => {
    expect(messages([optOut, { ...email, kinds: ['access'] }], ['stop_marketing'])).toEqual([
      expect.stringMatching(/^channels\.1\.kinds: .*access.*honours/),
    ])
    expect(parse([{ ...optOut, kinds: ['deletion'] }, email]).success).toBe(false)
    expect(parse([{ ...optOut, kinds: [] }, email]).success).toBe(false)
    expect(parse([{ ...optOut, kinds: ['stop_marketing', 'stop_marketing'] }, email]).success).toBe(false)
  })

  it('refuses an entry where a kind it honours is taken by no channel', () => {
    // Nothing takes a correction.
    expect(messages([optOut, post])).toEqual([expect.stringMatching(/^channels: .*correction.*no channel/)])
    // `source` counts too when the entry lists it.
    expect(messages([{ ...optOut, kinds: ['stop_marketing'] }], ['stop_marketing', 'source'])).toEqual([
      expect.stringMatching(/^channels: .*source.*no channel/),
    ])
    expect(parse([{ ...optOut, kinds: ['stop_marketing', 'source'] }], ['stop_marketing', 'source']).success).toBe(true)
  })

  it('lets an entry carry several web forms when each kind has one form at most', () => {
    const access = { type: 'web_form', url: 'https://example.test/access', kinds: ['access'] }
    const correct = { type: 'web_form', url: 'https://example.test/correct', kinds: ['correction'] }
    expect(parse([optOut, access, correct]).success).toBe(true)
    // One form for two kinds, another for the third.
    expect(parse([{ ...optOut, kinds: ['stop_marketing', 'access'] }, correct]).success).toBe(true)
  })

  it('refuses two web forms that could both take the same kind: the choice must never be the app\'s', () => {
    const other = { type: 'web_form', url: 'https://example.test/other' }
    // Two that name no kinds both take everything.
    expect(messages([{ type: 'web_form', url: 'https://example.test/opt-out' }, other])).toEqual(
      expect.arrayContaining([expect.stringMatching(/^channels\.1: .*web form.*stop_marketing/)])
    )
    // One that names none beside one that names some.
    expect(parse([optOut, other]).success).toBe(false)
    // Two lists that overlap.
    expect(
      parse([{ ...optOut, kinds: ['stop_marketing', 'access'] }, { ...other, kinds: ['access', 'correction'] }]).success
    ).toBe(false)
  })

  it('checks none of this on an entry nobody has checked: it may not carry a channel at all', () => {
    const unverified = {
      slug: 'example-broker',
      name: 'Example Broker',
      domains: ['example.test'],
      category: 'marketing',
      jurisdictions: ['US'],
      verification: { status: 'unverified', origin: 'An old list.' },
    }
    expect(brokerSchema.safeParse(unverified).success).toBe(true)
    expect(brokerSchema.safeParse({ ...unverified, channels: [optOut] }).success).toBe(false)
  })
})

describe('a note about a web form', () => {
  const form = { type: 'web_form', url: 'https://example.test/opt-out' }
  const parse = (form_note: unknown, channel: Record<string, unknown> = form) =>
    brokerSchema.safeParse({ ...broker, channels: [{ ...channel, form_note }] })

  it('is one sentence of plain text on a web form', () => {
    const note = 'The form asks which right you are exercising: choose “Opt out of marketing”.'
    const parsed = parse(note)
    expect(parsed.success).toBe(true)
    expect(parsed.data?.channels[0]).toMatchObject({ form_note: note })
  })

  it('carries no link, no markup and no second line, and is not long', () => {
    for (const note of [
      'See https://example.test/help for how to fill it in.',
      'See http://example.test/help.',
      'See www.example.test for help.',
      'Choose <b>Opt out</b>.',
      'Choose [Opt out](https://example.test).',
      'Line one.\nLine two.',
      '',
      '   ',
      'x'.repeat(301),
      42,
    ]) {
      expect(parse(note).success, JSON.stringify(note)).toBe(false)
    }
  })

  it('carries no bare domain and no email address either', () => {
    for (const note of [
      'Fill it in at example.com.',
      'The form is on optout.example.com.au, under Privacy.',
      'See Example.COM for help.',
      'Questions go to privacy@example.com instead.',
    ]) {
      const parsed = parse(note)
      expect(parsed.success, note).toBe(false)
      expect(parsed.error?.issues[0].message, note).toMatch(/no link/)
    }
  })

  it('still allows the full stops of ordinary sentences, abbreviations and numbers', () => {
    for (const note of [
      'The form asks for your name, e.g. as it appears on your bill. It has a CAPTCHA.',
      'Choose "U.S. residents" only if you live there; i.e. not here.',
      'Version 2.5 of the form asks for a phone number.',
    ]) {
      expect(parse(note).success, note).toBe(true)
    }
  })

  it('belongs to a web form only', () => {
    expect(parse('A note.', { type: 'email', address: 'privacy@example.test' }).success).toBe(false)
    expect(parse('A note.', { type: 'post', address: 'PO Box 1' }).success).toBe(false)
  })
})

describe('what a broker needs and how long it takes', () => {
  it('accepts the details a broker says it needs and the days it says it takes', () => {
    const parsed = brokerSchema.parse({
      ...broker,
      identifiers_needed: ['name', 'email', 'phone', 'address', 'date_of_birth'],
      expected_days: 14,
    })
    expect(parsed.identifiers_needed).toEqual(['name', 'email', 'phone', 'address', 'date_of_birth'])
    expect(parsed.expected_days).toBe(14)
  })

  it('leaves both out when the entry does not give them', () => {
    const parsed = brokerSchema.parse(broker)
    expect(parsed.identifiers_needed).toBeUndefined()
    expect(parsed.expected_days).toBeUndefined()
  })

  it('rejects a detail it does not know and a time that is not a positive whole number of days', () => {
    expect(brokerSchema.safeParse({ ...broker, identifiers_needed: ['passport'] }).success).toBe(false)
    for (const expected_days of [0, -3, 1.5, '14']) {
      expect(brokerSchema.safeParse({ ...broker, expected_days }).success, String(expected_days)).toBe(false)
    }
  })
})

describe('verification', () => {
  /** All an entry nobody has checked may hold: which company, and where the entry came from. */
  const unverified = {
    slug: broker.slug,
    name: broker.name,
    domains: broker.domains,
    category: broker.category,
    jurisdictions: ['US'],
    verification: { status: 'unverified', origin: 'Imported from an old list. Never checked.' },
  }

  it('lets an unverified entry say only which company it is and where the entry came from', () => {
    const parsed = brokerSchema.parse(unverified)
    expect(parsed).toMatchObject(unverified)
    expect(parsed.channels).toEqual([])
    expect(parsed.honours).toEqual([])
    expect(parsed.limits).toEqual([])
  })

  // Nobody has read any of this from the company's own site, so none of it
  // may be in the file: not a way to reach the company, and not a claim
  // about what it does.
  it('refuses every unchecked detail on an unverified entry', () => {
    const details: Record<string, unknown> = {
      channels: [{ type: 'email', address: 'privacy@example.test' }],
      honours: ['stop_marketing'],
      identifiers_needed: ['name', 'email'],
      expected_days: 3,
      limits: ['Only by post.'],
      notes: 'Email privacy@example.test with your details.',
      legal_name: 'Example Broker Pty Ltd',
    }
    for (const [key, value] of Object.entries(details)) {
      const result = brokerSchema.safeParse({ ...unverified, [key]: value })
      expect(result.success, key).toBe(false)
      expect(result.error?.issues.map((issue) => issue.path.join('.')), key).toEqual([key])
      expect(result.error?.issues[0].message, key).toMatch(/unverified entry/)
    }
    // Empty is still carrying the field.
    for (const key of ['channels', 'honours', 'limits']) {
      expect(brokerSchema.safeParse({ ...unverified, [key]: [] }).success, key).toBe(false)
    }
    for (const channel of [
      { type: 'web_form', url: 'https://example.test/opt-out' },
      { type: 'post', address: 'PO Box 1' },
    ]) {
      expect(brokerSchema.safeParse({ ...unverified, channels: [channel] }).success, channel.type).toBe(false)
    }
  })

  it('still refuses an unknown field on an unverified entry', () => {
    expect(brokerSchema.safeParse({ ...unverified, phone: '1-800-555-0100' }).success).toBe(false)
  })

  // A name or an origin is the one place left on an unverified entry where an unchecked
  // contact detail could be written. Neither may hold one.
  it('refuses an email address, a web address or a phone-like number in the name or the origin', () => {
    const contacts = [
      'privacy@example.com',
      'Write to Privacy@Example.co.uk.',
      'https://example.com/privacy',
      'http://example.com',
      'www.example.com',
      'example.com/opt-out',
      '1-800-555-0100',
      '+1 (800) 555 0100',
      '(02) 9999 0000',
      '1300 123 456',
      '13 23 45',
      '0491570156',
    ]
    for (const contact of contacts) {
      for (const [field, value] of [
        ['name', { ...unverified, name: `Example Broker ${contact}` }],
        ['verification.origin', { ...unverified, verification: { status: 'unverified', origin: `Old list; ${contact}` } }],
      ] as const) {
        const result = brokerSchema.safeParse(value)
        expect(result.success, `${field}: ${contact}`).toBe(false)
        expect(result.error?.issues.map((issue) => issue.path.join('.')), `${field}: ${contact}`).toEqual([field])
        expect(result.error?.issues[0].message, `${field}: ${contact}`).toMatch(/unverified entry/)
      }
    }
  })

  it('still lets a name be a brand that is a domain, and an origin carry a date or a year', () => {
    for (const name of ['411.com', 'Addresses.com', 'Apollo.io', 'PublicRecords360', 'Area 51 Data']) {
      expect(brokerSchema.safeParse({ ...unverified, name }).success, name).toBe(true)
    }
    for (const origin of [
      "Imported from the project's original seed list (January 2026). Never checked against the company's site.",
      'Listed on 2026-01-15 by a contributor; never checked.',
      'One of 59 names from an old list, checked by nobody since 2019.',
    ]) {
      expect(brokerSchema.safeParse({ ...unverified, verification: { status: 'unverified', origin } }).success, origin).toBe(true)
    }
  })

  it('requires the origin of an unverified entry', () => {
    expect(brokerSchema.safeParse({ ...unverified, verification: { status: 'unverified' } }).success).toBe(false)
    expect(
      brokerSchema.safeParse({ ...unverified, verification: { status: 'unverified', origin: '  ' } }).success
    ).toBe(false)
  })

  it('does not let an unverified entry carry the marks of a checked one', () => {
    const verification = { ...broker.verification, status: 'unverified', origin: 'An old list.' }
    expect(brokerSchema.safeParse({ ...unverified, verification }).success).toBe(false)
  })

  it('requires the date, the source and the method of a verified entry, and no origin', () => {
    for (const missing of ['source_url', 'last_verified', 'method'] as const) {
      const verification: Record<string, string> = { ...broker.verification }
      delete verification[missing]
      expect(brokerSchema.safeParse({ ...broker, verification }).success, missing).toBe(false)
    }
    const verification = { ...broker.verification, origin: 'An old list.' }
    expect(brokerSchema.safeParse({ ...broker, verification }).success).toBe(false)
  })

  it('rejects a status it does not know', () => {
    const verification = { ...broker.verification, status: 'probably' }
    expect(brokerSchema.safeParse({ ...broker, verification }).success).toBe(false)
  })

  it('requires a verified entry to give a channel and a kind of request it honours', () => {
    expect(brokerSchema.safeParse({ ...broker, honours: undefined }).success).toBe(false)
    expect(brokerSchema.safeParse({ ...broker, honours: [] }).success).toBe(false)
    expect(brokerSchema.safeParse({ ...broker, channels: undefined }).success).toBe(false)
    expect(brokerSchema.safeParse({ ...broker, channels: [] }).success).toBe(false)
  })

  it('reads a verified entry exactly as before', () => {
    const full = {
      ...broker,
      channels: [{ type: 'post', address: 'PO Box 1\nSOMEWHERE QLD 4000' }],
      legal_name: 'Example Broker Pty Ltd',
      identifiers_needed: ['name', 'email'],
      expected_days: 14,
      limits: ['Only by post.'],
      notes: 'Read from the privacy page.',
    }
    expect(brokerSchema.parse(full)).toEqual(full)
    // The order of the fields is part of an entry's content hash.
    expect(Object.keys(brokerSchema.parse(broker))).toEqual([
      'slug',
      'name',
      'domains',
      'category',
      'jurisdictions',
      'channels',
      'honours',
      'limits',
      'verification',
    ])
  })
})

describe('isVerified and the channels that may be offered', () => {
  const channels = [
    { type: 'email', address: 'privacy@example.test' },
    { type: 'web_form', url: 'https://example.test/opt-out' },
    { type: 'post', address: 'PO Box 1' },
  ]

  it('offers every channel of a verified entry', () => {
    const entry = brokerSchema.parse({ ...broker, channels })
    expect(isVerified(entry)).toBe(true)
    expect(offeredChannels(entry).map((channel) => channel.type)).toEqual(['email', 'web_form', 'post'])
  })

  it('has no channel to offer for an unverified entry', () => {
    const entry = brokerSchema.parse({
      slug: broker.slug,
      name: broker.name,
      domains: broker.domains,
      category: broker.category,
      jurisdictions: broker.jurisdictions,
      verification: { status: 'unverified', origin: 'An old list.' },
    })
    expect(isVerified(entry)).toBe(false)
    expect(entry.channels).toEqual([])
    expect(offeredChannels(entry)).toEqual([])
  })
})

describe('rulePackSchema', () => {
  const rules = {
    regime: 'AU',
    request_kinds: ['stop_marketing', 'source', 'access', 'correction'],
    response_days: 30,
    regulator: 'Office of the Australian Information Commissioner (OAIC)',
    templates: { stop_marketing: 'au-app7' },
    wording_verified: false,
    notice: 'This is not legal advice.',
  }

  it('accepts the Australian pack', () => {
    expect(rulePackSchema.safeParse(rules).success).toBe(true)
  })

  it('rejects a response time that is not a positive whole number of days', () => {
    for (const response_days of [0, -1, 1.5, '30']) {
      expect(rulePackSchema.safeParse({ ...rules, response_days }).success).toBe(false)
    }
  })

  it('takes the number of days after which a done request is to be checked again, and no nonsense for it', () => {
    expect(rulePackSchema.safeParse({ ...rules, recheck_days: 180 }).data).toMatchObject({ recheck_days: 180 })
    // Not every regime need have one: without it there is no reminder.
    expect(rulePackSchema.safeParse(rules).data?.recheck_days).toBeUndefined()
    for (const recheck_days of [0, -180, 1.5, '180', null]) {
      expect(rulePackSchema.safeParse({ ...rules, recheck_days }).success, String(recheck_days)).toBe(false)
    }
  })

  it('rejects a template for a request kind it does not know', () => {
    const templates = { deletion: 'au-app7' }
    expect(rulePackSchema.safeParse({ ...rules, templates }).success).toBe(false)
  })

  const complaint = {
    complaint_template: 'au-complaint',
    complaint_response_days: 30,
    complaint_source_url: 'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
    complaint_read_on: '2026-12-01',
  }
  const regulator_complaint = {
    short_name: 'OAIC',
    template: 'au-oaic-complaint',
    form_url: 'https://webform.oaic.gov.au/prod?entitytype=Complaint&layoutcode=ComplaintWF',
    source_urls: [
      'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
      'https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us',
    ],
    schemes_url: 'https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us',
    read_on: '2026-12-01',
  }
  const action = {
    id: 'do-not-call-register',
    title: 'Do Not Call Register',
    summary: 'Registering a number is free.',
    link: 'https://www.donotcall.gov.au/consumers/register-your-numbers',
    source_url: 'https://www.donotcall.gov.au/about/about-the-do-not-call-register',
    read_on: '2026-12-01',
  }

  it('accepts a pack with a complaint, the regulator\'s form and one-off actions', () => {
    const parsed = rulePackSchema.safeParse({ ...rules, ...complaint, regulator_complaint, one_off_actions: [action] })
    expect(parsed.success).toBe(true)
    expect(parsed.data).toMatchObject({ complaint_response_days: 30, one_off_actions: [action] })
  })

  it('has no one-off actions unless the pack lists some', () => {
    expect(rulePackSchema.parse(rules).one_off_actions).toEqual([])
  })

  it('wants the day the complaint\'s source page was read as a date', () => {
    for (const complaint_read_on of ['1 December 2026', '2026-13-01', '', 20261201]) {
      expect(rulePackSchema.safeParse({ ...rules, ...complaint, complaint_read_on }).success).toBe(false)
    }
  })

  it('wants the complaint\'s template, response time, source page and the day it was read together or not at all', () => {
    for (const missing of Object.keys(complaint)) {
      const partial: Record<string, unknown> = { ...rules, ...complaint }
      delete partial[missing]
      expect(rulePackSchema.safeParse(partial).success, missing).toBe(false)
    }
    for (const complaint_response_days of [0, -30, 1.5, '30']) {
      expect(rulePackSchema.safeParse({ ...rules, ...complaint, complaint_response_days }).success).toBe(false)
    }
  })

  it('wants the regulator\'s form as an https address, with where and when it was read', () => {
    const bad = [
      { ...regulator_complaint, form_url: 'http://webform.oaic.gov.au/prod' },
      { ...regulator_complaint, source_urls: [] },
      { ...regulator_complaint, read_on: '1 December 2026' },
      { ...regulator_complaint, phone: '1300 000 000' },
    ]
    for (const value of bad) {
      expect(rulePackSchema.safeParse({ ...rules, regulator_complaint: value }).success, JSON.stringify(value)).toBe(false)
    }
    const unnamed: Record<string, unknown> = { ...regulator_complaint }
    delete unnamed.short_name
    expect(rulePackSchema.safeParse({ ...rules, regulator_complaint: unnamed }).success).toBe(false)
  })

  it('wants the page about other dispute schemes named in a field of its own, as one of the pages that were read', () => {
    const pack = (value: Record<string, unknown>) => rulePackSchema.safeParse({ ...rules, regulator_complaint: value })
    expect(pack(regulator_complaint).success).toBe(true)

    const unnamed: Record<string, unknown> = { ...regulator_complaint }
    delete unnamed.schemes_url
    expect(pack(unnamed).success).toBe(false)
    expect(pack({ ...regulator_complaint, schemes_url: 'http://www.oaic.gov.au/privacy' }).success).toBe(false)
    // A page nobody recorded as read cannot be linked as the source of what the app says.
    expect(pack({ ...regulator_complaint, schemes_url: 'https://www.oaic.gov.au/some-other-page' }).success).toBe(false)
    // Which page it is no longer depends on the order the pages are listed in.
    const reordered = { ...regulator_complaint, source_urls: [...regulator_complaint.source_urls].reverse() }
    expect(pack(reordered).data?.regulator_complaint?.schemes_url).toBe(regulator_complaint.schemes_url)
  })

  it('wants every one-off action to say where it was read and when, and no ID twice', () => {
    for (const field of ['id', 'title', 'summary', 'link', 'source_url', 'read_on']) {
      const partial: Record<string, unknown> = { ...action }
      delete partial[field]
      expect(rulePackSchema.safeParse({ ...rules, one_off_actions: [partial] }).success, field).toBe(false)
    }
    expect(rulePackSchema.safeParse({ ...rules, one_off_actions: [{ ...action, link: 'http://donotcall.gov.au' }] }).success).toBe(false)
    expect(rulePackSchema.safeParse({ ...rules, one_off_actions: [action, action] }).success).toBe(false)
  })
})

describe('the Australian rule pack as shipped', () => {
  const pack = rulePackSchema.parse(parse(readFileSync(join(process.cwd(), 'registry', 'rules', 'au.yaml'), 'utf8')))

  it('gives 30 days for a complaint to the organisation, with the page that says so', () => {
    expect(pack).toMatchObject({
      complaint_template: 'au-complaint',
      complaint_response_days: 30,
      complaint_source_url: 'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
      complaint_read_on: '2026-12-01',
    })
  })

  it('names the regulator\'s own form and the two pages read, and the day they were read', () => {
    expect(pack.regulator_complaint).toEqual({
      short_name: 'OAIC',
      template: 'au-oaic-complaint',
      form_url: 'https://webform.oaic.gov.au/prod?entitytype=Complaint&layoutcode=ComplaintWF',
      source_urls: [
        'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
        'https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us',
      ],
      schemes_url: 'https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us',
      read_on: '2026-12-01',
    })
  })

  it('lists one one-off action, the Do Not Call Register, with its link and source', () => {
    expect(pack.one_off_actions).toHaveLength(1)
    expect(pack.one_off_actions[0]).toMatchObject({
      id: 'do-not-call-register',
      title: 'Do Not Call Register',
      link: 'https://www.donotcall.gov.au/consumers/register-your-numbers',
      source_url: 'https://www.donotcall.gov.au/about/about-the-do-not-call-register',
      read_on: '2026-12-01',
    })
  })

  it('says about the register only what was read', () => {
    // The facts of the M3 brief, and no others.
    expect(pack.one_off_actions[0].summary).toBe(
      'The Do Not Call Register is run by the ACMA. Registering an Australian number that you use for private or domestic purposes is free, and you do it once: a number stays registered until it is removed. It opts the number out of most unsolicited telemarketing calls. Telemarketers have 30 days to recognise a registration.'
    )
  })
})

// `UNCHECKED_DETAILS` is a list kept by hand. A field added to the schema
// later must not become something an unchecked entry can quietly carry.
describe('what an unverified entry may hold, against the schema', () => {
  const nameToCheck = {
    slug: 'example-broker',
    name: 'Example Broker',
    domains: ['example.test'],
    category: 'marketing',
    jurisdictions: ['US'],
    verification: { status: 'unverified', origin: 'From a list nobody has checked.' },
  }

  it('is exactly the six fields of a name to check', () => {
    expect(Object.keys(nameToCheck).sort()).toEqual([...UNVERIFIED_FIELDS].sort())
    expect(brokerSchema.safeParse(nameToCheck).success).toBe(true)
  })

  it('puts every field of a broker file in one list or the other, and none in both', () => {
    expect(BROKER_FIELDS.length).toBeGreaterThan(UNVERIFIED_FIELDS.length)
    expect([...UNVERIFIED_FIELDS, ...UNCHECKED_DETAILS].sort()).toEqual([...BROKER_FIELDS].sort())
  })

  it('refuses every other field of the schema on an unverified entry, by name, whatever it holds', () => {
    const others = BROKER_FIELDS.filter((field) => !(UNVERIFIED_FIELDS as readonly string[]).includes(field))
    expect(others.length).toBeGreaterThan(0)
    for (const field of others) {
      // A value the verified schema takes, where one is known, and an empty one.
      const values: unknown[] = [(broker as Record<string, unknown>)[field], [], '', undefined]
      for (const value of values) {
        const result = brokerSchema.safeParse({ ...nameToCheck, [field]: value })
        expect(result.success, `${field}: ${JSON.stringify(value)}`).toBe(false)
        const issue = result.error?.issues.find((candidate) => candidate.path[0] === field)
        expect(issue?.message, field).toMatch(/An unverified entry may not carry/)
      }
    }
  })
})
