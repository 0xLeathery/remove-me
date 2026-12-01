import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getTemplate } from '@/lib/requests/templates'
import { RegistryError, loadRegistry } from '../load'
import { offeredChannels } from '../schema'

describe('the registry shipped with the app', () => {
  const registry = loadRegistry()

  const verified = registry.brokers.filter((entry) => entry.verification.status === 'verified')
  const unverified = registry.brokers.filter((entry) => entry.verification.status === 'unverified')

  it('holds exactly two verified brokers, both Australian', () => {
    expect(verified.map((entry) => entry.slug)).toEqual(['equifax-marketing-au', 'experian-au'])
    expect(verified.map((entry) => entry.jurisdictions)).toEqual([['AU'], ['AU']])
  })

  it('holds the 59 entries of the original US seed list, every one marked unverified', () => {
    expect(unverified).toHaveLength(59)
    expect(registry.brokers).toHaveLength(61)
    for (const entry of unverified) {
      expect(entry.slug, entry.slug).toMatch(/^us-/)
      expect(entry.jurisdictions, entry.slug).toEqual(['US'])
      expect(entry.honours, entry.slug).toEqual([])
      expect(entry.verification, entry.slug).toEqual({
        status: 'unverified',
        origin:
          "Imported from the project's original seed list (January 2026). Never checked against the company's site.",
      })
      for (const channel of entry.channels) {
        if (channel.type === 'web_form') expect(channel.form_fields, entry.slug).toBeUndefined()
      }
    }
  })

  // These pin the contact details to what was read from each company's own
  // site. A change here must come with a new source check, not a guess.
  it('gives Equifax Australia Marketing Services the email and postal channels on its privacy policy', () => {
    const equifax = registry.brokers.find((entry) => entry.slug === 'equifax-marketing-au')
    expect(equifax).toMatchObject({
      name: 'Equifax Australia Marketing Services',
      legal_name: 'Equifax Australia Marketing Services Pty Limited',
      domains: ['equifax.com.au'],
      jurisdictions: ['AU'],
      honours: ['stop_marketing', 'source', 'access'],
      verification: {
        status: 'verified',
        last_verified: '2026-12-01',
        source_url: 'https://www.equifax.com.au/privacy',
      },
    })
    expect(equifax?.channels).toEqual([
      { type: 'email', address: 'customercomplaintsAU@equifax.com' },
      {
        type: 'post',
        address:
          'Equifax Australia Marketing Services Pty Limited\nGPO Box 13294\nBRISBANE QLD 4001',
      },
    ])
  })

  it('gives Experian Australia its web form only', () => {
    const experian = registry.brokers.find((entry) => entry.slug === 'experian-au')
    expect(experian).toMatchObject({
      name: 'Experian Australia',
      domains: ['experian.com.au'],
      honours: ['stop_marketing'],
      verification: {
        status: 'verified',
        last_verified: '2026-12-01',
        source_url: 'https://www.experian.com.au/data-and-marketing/consumer-opt-out',
      },
    })
    expect(experian?.channels).toEqual([
      {
        type: 'web_form',
        url: 'https://www.experian.com.au/data-and-marketing/consumer-opt-out',
        form_fields: [
          { label: 'Email', value: 'email', required: true },
          { label: 'Secondary Email Address', value: 'none', required: false },
          { label: 'First Name', value: 'first_name', required: false },
          { label: 'Last Name', value: 'last_name', required: false },
          { label: 'Mobile Phone', value: 'phone', required: false },
          { label: 'Address', value: 'address', required: false },
          { label: 'Comments', value: 'none', required: false },
        ],
      },
    ])
  })

  it('gives its verified entries only the one email address read from a company site', () => {
    const found = JSON.stringify(verified).match(/[\w.+-]+@[\w-]+\.[\w.-]+/g)
    expect(found).toEqual(['customercomplaintsAU@equifax.com'])
  })

  // The seed list named three email addresses. Nobody has checked them; they
  // are data only and are never offered (`offeredChannels`). Pinned here so
  // that no other unchecked address can arrive unnoticed.
  it('carries no unchecked email address beyond the three of the seed list', () => {
    const channels = unverified.flatMap((entry) => entry.channels)
    const emails = channels.flatMap((channel) => (channel.type === 'email' ? [channel.address] : []))
    expect(emails.sort()).toEqual(['optout@epsilon.com', 'privacy@corelogic.com', 'support@pipl.com'])
    expect(unverified.flatMap((entry) => offeredChannels(entry))).toEqual([])
  })

  it('holds the Australian rule pack', () => {
    expect(registry.rules).toEqual([
      {
        regime: 'AU',
        request_kinds: ['stop_marketing', 'source', 'access', 'correction'],
        response_days: 30,
        regulator: 'Office of the Australian Information Commissioner (OAIC)',
        templates: { stop_marketing: 'au-app7', access: 'au-app12', correction: 'au-app13' },
        wording_verified: true,
        wording_checked_on: '2026-12-01',
        wording_source:
          'https://www.oaic.gov.au/privacy/australian-privacy-principles/read-the-australian-privacy-principles',
        notice: 'This is not legal advice.',
      },
    ])
  })

  it('names a letter template the app carries for every kind the rule pack maps', () => {
    for (const pack of registry.rules) {
      for (const [kind, id] of Object.entries(pack.templates)) {
        expect(getTemplate(id)?.kind, `${pack.regime} ${kind}`).toBe(kind)
      }
    }
  })

  it('gives every broker a content hash that changes with its content', () => {
    for (const entry of registry.brokers) {
      expect(registry.hashes[entry.slug]).toMatch(/^[0-9a-f]{64}$/)
    }
    expect(registry.hashes['experian-au']).not.toBe(registry.hashes['equifax-marketing-au'])
  })
})

describe('loadRegistry on a broken registry', () => {
  let dir: string

  const valid = [
    'slug: example-broker',
    'name: Example Broker',
    'domains: [example.test]',
    'category: marketing',
    'jurisdictions: [AU]',
    'channels:',
    '  - type: post',
    '    address: PO Box 1',
    'honours: [stop_marketing]',
    'verification:',
    '  status: verified',
    '  last_verified: 2026-12-01',
    '  source_url: https://example.test/privacy',
    '  method: Read by a person.',
    '',
  ].join('\n')

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'remove-me-registry-'))
    mkdirSync(join(dir, 'brokers'))
    mkdirSync(join(dir, 'rules'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('loads a valid entry', () => {
    writeFileSync(join(dir, 'brokers', 'example-broker.yaml'), valid)
    expect(loadRegistry(dir).brokers).toHaveLength(1)
  })

  it('names the file when an entry is invalid', () => {
    writeFileSync(join(dir, 'brokers', 'example-broker.yaml'), valid.replace('https://', 'http://'))
    expect(() => loadRegistry(dir)).toThrow(RegistryError)
    expect(() => loadRegistry(dir)).toThrow(/example-broker\.yaml/)
  })

  it('refuses a file whose name does not match its slug', () => {
    writeFileSync(join(dir, 'brokers', 'other-name.yaml'), valid)
    expect(() => loadRegistry(dir)).toThrow(/other-name\.yaml/)
  })

  it('treats a missing registry directory as an error, not as an empty registry', () => {
    const missing = join(dir, 'not-here')
    expect(() => loadRegistry(missing)).toThrow(RegistryError)
    expect(() => loadRegistry(missing)).toThrow(/not-here/)
  })

  it('treats a missing brokers or rules folder as an error', () => {
    rmSync(join(dir, 'rules'), { recursive: true })
    expect(() => loadRegistry(dir)).toThrow(/rules/)
    mkdirSync(join(dir, 'rules'))
    rmSync(join(dir, 'brokers'), { recursive: true })
    expect(() => loadRegistry(dir)).toThrow(/brokers/)
  })

  it('names the file when the YAML cannot be parsed', () => {
    writeFileSync(join(dir, 'brokers', 'example-broker.yaml'), 'slug: [unclosed')
    expect(() => loadRegistry(dir)).toThrow(/example-broker\.yaml/)
  })
})
