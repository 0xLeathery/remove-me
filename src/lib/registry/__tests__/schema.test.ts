import { describe, expect, it } from 'vitest'
import { brokerSchema, isVerified, offeredChannels, rulePackSchema } from '../schema'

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

  it('rejects a template for a request kind it does not know', () => {
    const templates = { deletion: 'au-app7' }
    expect(rulePackSchema.safeParse({ ...rules, templates }).success).toBe(false)
  })
})
