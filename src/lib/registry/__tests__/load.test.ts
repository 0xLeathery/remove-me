import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getComplaintTemplate, getRegulatorTemplate, getTemplate } from '@/lib/requests/templates'
import { RegistryError, loadRegistry, registryDir } from '../load'
import { offeredChannels } from '../schema'

describe('the registry shipped with the app', () => {
  const registry = loadRegistry()

  const verified = registry.brokers.filter((entry) => entry.verification.status === 'verified')
  const unverified = registry.brokers.filter((entry) => entry.verification.status === 'unverified')

  // The verified set. Adding a broker means adding it here too, after its
  // contact details have been read from its own site.
  it('holds thirteen verified brokers, every one for Australia', () => {
    expect(verified.map((entry) => entry.slug)).toEqual([
      'acxiom-au',
      'apollo-au',
      'contactout-au',
      'cotality-au',
      'domain-au',
      'equifax-marketing-au',
      'experian-au',
      'liveramp-au',
      'lusha-au',
      'quantium-au',
      'rocketreach-au',
      'thryv-au',
      'zoominfo-au',
    ])
    for (const entry of verified) {
      expect(entry.jurisdictions, entry.slug).toEqual(['AU'])
      expect(entry.verification, entry.slug).toMatchObject({ status: 'verified', last_verified: '2026-12-01' })
    }
  })

  it('offers every kind of request for at least one verified broker by letter', () => {
    for (const kind of ['stop_marketing', 'access', 'correction'] as const) {
      const byLetter = verified.filter(
        (entry) => entry.honours.includes(kind) && entry.channels.some((channel) => channel.type !== 'web_form')
      )
      expect(byLetter.length, kind).toBeGreaterThan(0)
    }
  })

  it('holds the 59 entries of the original US seed list, every one marked unverified', () => {
    expect(unverified).toHaveLength(59)
    expect(registry.brokers).toHaveLength(72)
    for (const entry of unverified) {
      expect(entry.slug, entry.slug).toMatch(/^us-/)
      // A name to check and nothing more: which company, what kind, which country.
      expect(Object.keys(entry).sort(), entry.slug).toEqual([
        'category',
        'channels',
        'domains',
        'honours',
        'jurisdictions',
        'limits',
        'name',
        'slug',
        'verification',
      ])
      expect(entry.jurisdictions, entry.slug).toEqual(['US'])
      expect(entry.domains, entry.slug).toHaveLength(1)
      expect(entry.channels, entry.slug).toEqual([])
      expect(entry.honours, entry.slug).toEqual([])
      expect(entry.limits, entry.slug).toEqual([])
      expect(entry.verification, entry.slug).toEqual({
        status: 'unverified',
        origin:
          "Imported from the project's original seed list (January 2026). Never checked against the company's site.",
      })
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

  it('gives its verified entries only the email addresses read from the companies\' own sites', () => {
    const channels = verified.flatMap((entry) =>
      entry.channels.flatMap((channel) => (channel.type === 'email' ? [`${entry.slug} ${channel.address}`] : []))
    )
    expect(channels).toEqual([
      'apollo-au privacy@apollo.io',
      'contactout-au support@contactout.com',
      'cotality-au AU-Privacy@Cotality.com',
      'domain-au support@domain.com.au',
      'equifax-marketing-au customercomplaintsAU@equifax.com',
      'lusha-au privacy@lusha.com',
      'quantium-au privacy@quantium.com.au',
      'rocketreach-au privacy@rocketreach.co',
      'thryv-au ThryvPrivacy_au@thryv.com',
      'zoominfo-au privacy@zoominfo.com',
    ])
    // The only other address in a verified file is one a note mentions.
    const everywhere = JSON.stringify(verified).match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? []
    const offered = channels.map((line) => line.split(' ')[1])
    expect(everywhere.filter((address) => !offered.includes(address))).toEqual(['support@pricefinder.com.au'])
  })

  it('gives its verified entries only the web forms and postal addresses read from the companies\' own sites', () => {
    const forms = verified.flatMap((entry) =>
      entry.channels.flatMap((channel) =>
        channel.type === 'web_form' ? [`${entry.slug} ${channel.url}${channel.kinds ? ` [${channel.kinds.join(', ')}]` : ''}`] : []
      )
    )
    expect(forms).toEqual([
      'acxiom-au https://enterpriseot-privacy.my.onetrust.com/webform/c0a325be-6f68-46be-a0de-e4a750890f7d/237d294b-49ff-4d3c-a728-f4839c8d081b',
      'apollo-au https://www.apollo.io/privacy-policy/remove [stop_marketing]',
      'apollo-au https://www.apollo.io/privacy-policy/information-claim [access]',
      'domain-au https://privacy.costar.com/DSAR-submission/',
      'experian-au https://www.experian.com.au/data-and-marketing/consumer-opt-out',
      'liveramp-au https://submit-irm.trustarc.com/services/validation/5cd95301-1855-4698-8929-3b7e5e14750b',
      'lusha-au https://www.lusha.com/privacy-center/request-removal/ [stop_marketing]',
      'lusha-au https://www.lusha.com/privacy-center/request-access-data/ [access]',
      'lusha-au https://www.lusha.com/privacy-center/edit-my-profile/ [correction]',
      'rocketreach-au https://rocketreach.co/remove-profile',
      'zoominfo-au https://privacyrequest.zoominfo.com/remove/verify [stop_marketing]',
      'zoominfo-au https://privacyrequest.zoominfo.com/access/verify [access]',
      'zoominfo-au https://privacyrequest.zoominfo.com/update/verify [correction]',
    ])
    const post = verified.flatMap((entry) =>
      entry.channels.flatMap((channel) => (channel.type === 'post' ? [`${entry.slug}: ${channel.address.trim()}`] : []))
    )
    expect(post).toEqual([
      'acxiom-au: Acxiom LLC\nConsumer Care Advocate CWY0301-026\nAttention: Australia – Privacy Rights Requests\nP.O. Box 2000\nConway, AR 72033\nUNITED STATES OF AMERICA',
      'equifax-marketing-au: Equifax Australia Marketing Services Pty Limited\nGPO Box 13294\nBRISBANE QLD 4001',
      'rocketreach-au: RocketReach\n144 N 7th St, PO #421\nBrooklyn, NY 11211\nUNITED STATES OF AMERICA',
      'zoominfo-au: ZoomInfo\nAttn: Privacy\n330 W Columbia Way, Floor 8\nVancouver, WA 98660\nUNITED STATES OF AMERICA',
    ])
  })

  // Read as text, so a comment or a field the loader drops cannot hide one.
  // A contact detail belongs in the registry only once it has been read from
  // the company's own site, which makes the entry a verified one.
  it('carries no email address, web address or phone number in any unverified file', () => {
    const dir = join(registryDir(), 'brokers')
    const files = readdirSync(dir).filter((name) => name.endsWith('.yaml'))
    const unchecked = files.filter((name) => /^\s*status:\s*unverified\s*$/m.test(readFileSync(join(dir, name), 'utf8')))
    expect(unchecked).toHaveLength(59)

    for (const name of unchecked) {
      const text = readFileSync(join(dir, name), 'utf8')
      expect(text, `${name}: an email address`).not.toMatch(/@/)
      expect(text, `${name}: a web address`).not.toMatch(/[a-z][a-z0-9+.-]*:\/\/|\bwww\./i)
      // Seven or more digits, however they are spaced or grouped.
      expect(text, `${name}: a phone number`).not.toMatch(/\+?\d(?:[\s().-]*\d){6,}/)
      expect(text, `${name}: a path on a site`).not.toMatch(/\.[a-z]{2,}\//i)
      for (const key of ['channels', 'honours', 'identifiers_needed', 'expected_days', 'limits', 'notes', 'legal_name']) {
        expect(text, `${name}: ${key}`).not.toMatch(new RegExp(`^\\s*${key}\\s*:`, 'm'))
      }
    }
    expect(unverified.flatMap((entry) => offeredChannels(entry))).toEqual([])
  })

  it('holds the Australian rule pack', () => {
    // What it says about complaints, the regulator's form and one-off
    // actions is pinned in `schema.test.ts`.
    expect(registry.rules).toHaveLength(1)
    expect(registry.rules).toMatchObject([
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

  it('names a complaint template and a regulator template the app carries', () => {
    for (const pack of registry.rules) {
      if (pack.complaint_template) {
        expect(getComplaintTemplate(pack.complaint_template), `${pack.regime} complaint`).not.toBeNull()
      }
      if (pack.regulator_complaint) {
        expect(getRegulatorTemplate(pack.regulator_complaint.template), `${pack.regime} regulator`).not.toBeNull()
      }
    }
    expect(registry.rules[0].complaint_template).toBe('au-complaint')
    expect(registry.rules[0].regulator_complaint?.template).toBe('au-oaic-complaint')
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
