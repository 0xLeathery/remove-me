import { describe, expect, it } from 'vitest'
import { brokerSchema, rulePackSchema } from '../schema'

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
      { type: 'web_form', url: 'https://example.test/opt-out', form_fields: ['Email'] },
      { type: 'email', address: 'privacy@example.test' },
    ]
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
    const channels = [{ type: 'web_form', url: 'javascript:alert(1)', form_fields: [] }]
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
