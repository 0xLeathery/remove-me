import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/lib/db'
import {
  FULL_PROFILE,
  MINIMAL_PROFILE,
  PERSONA,
  createTestVault,
  vault,
  type TestVault,
} from '@/lib/db/repositories/__tests__/helpers'
import {
  getContactMailbox,
  listProfileDetails,
  replaceAddresses,
  replaceFormerNames,
  replacePhones,
  type ProfileDetails,
} from '@/lib/db/repositories/identifiers'
import { createProfile, updateProfileName, type Profile } from '@/lib/db/repositories/profiles'
import { changeRequest, getRequest, listRequestSummaries } from '@/lib/db/repositories/requests'
import { getBroker, getRegistry, getRulePack, isVerified } from '@/lib/registry'
import { channelTakes } from '@/lib/registry/schema'
import { loadRegistry } from '@/lib/registry/load'
import { FIXTURE_BROKER, FIXTURE_FORMS, useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import { markSent, prepareRequest, requestOptions, rewriteLetter, saveDraft, type PrepareInput } from '../prepare'
import { REF_PATTERN } from '../ref'
import { auApp12 } from '../templates/au-app12'
import { auApp13 } from '../templates/au-app13'
import { auApp7 } from '../templates/au-app7'

let test: TestVault
let fixture: FixtureRegistry

beforeEach(async () => {
  test = await createTestVault()
  fixture = useFixtureRegistry()
})

afterEach(() => {
  fixture.cleanup()
  test.cleanup()
})

const TODAY = '2026-12-01'
const EQUIFAX = 'equifax-marketing-au'
const EQUIFAX_LEGAL = 'Equifax Australia Marketing Services Pty Limited'
const FULL_NAME = 'Zebediah Quartermaine'
const CORRECTION = 'You list my street number as 21. It should say 12.'
const ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'
const NEW_ADDRESS = '99 Wattle Road, Paddington QLD 4064, Australia'
// A letter's list keeps each address's own first line, place and postcode beside its one line (as-sent.ts).
const ADDRESS_FIELDS = { line1: '12 Banksia Street', locality: 'Paddington', postcode: '4064' }
const NEW_ADDRESS_FIELDS = { ...ADDRESS_FIELDS, line1: '99 Wattle Road' }

function input(overrides: Partial<PrepareInput> = {}): PrepareInput {
  return { brokerSlug: EQUIFAX, kind: 'stop_marketing', channel: 'email', today: TODAY, ...overrides }
}

async function prepared(overrides: Partial<PrepareInput> = {}) {
  const result = await prepareRequest(vault, input(overrides))
  if (!result.ok) throw new Error(result.reason)
  const request = await getRequest(vault, result.id)
  if (!request) throw new Error('The request was not stored')
  return { result, request }
}

async function fullProfile(): Promise<{ profile: Profile; details: ProfileDetails }> {
  const profile = await createProfile(vault, FULL_PROFILE)
  return { profile, details: await listProfileDetails(vault, profile.id) }
}

describe('requestOptions', () => {
  const rules = () => getRulePack('AU')!

  it('offers Equifax the two kinds it honours that have a letter, by email or post', () => {
    // Its entry also lists `source`, which the APP 7 letter already asks for.
    expect(requestOptions(getBroker(EQUIFAX)!, rules())).toEqual([
      { kind: 'stop_marketing', legalBasis: 'APP 7', channels: ['email', 'post'] },
      { kind: 'access', legalBasis: 'APP 12', channels: ['email', 'post'] },
    ])
  })

  it('offers Experian its web form, for the one kind it honours', () => {
    expect(requestOptions(getBroker('experian-au')!, rules())).toEqual([
      { kind: 'stop_marketing', legalBasis: 'APP 7', channels: ['web_form'] },
    ])
  })

  it('offers a broker\'s web form for every kind it honours, beside the letter channels', () => {
    expect(requestOptions(getBroker(FIXTURE_BROKER.slug)!, rules())).toEqual([
      { kind: 'stop_marketing', legalBasis: 'APP 7', channels: ['email', 'web_form', 'post'] },
      { kind: 'access', legalBasis: 'APP 12', channels: ['email', 'web_form', 'post'] },
      { kind: 'correction', legalBasis: 'APP 13', channels: ['email', 'web_form', 'post'] },
    ])
  })

  it('offers LiveRamp, whose only channel is a form, all three kinds it honours through that form', () => {
    expect(requestOptions(getBroker('liveramp-au')!, rules())).toEqual([
      { kind: 'stop_marketing', legalBasis: 'APP 7', channels: ['web_form'] },
      { kind: 'access', legalBasis: 'APP 12', channels: ['web_form'] },
      { kind: 'correction', legalBasis: 'APP 13', channels: ['web_form'] },
    ])
  })

  // The first channel listed is the one the prepare form has selected to begin with.
  it('lists email first, then the web form, then post', () => {
    for (const entry of getRegistry().brokers) {
      for (const option of requestOptions(entry, rules())) {
        const order = option.channels.map((channel) => ['email', 'web_form', 'post'].indexOf(channel))
        expect(order, `${entry.slug} ${option.kind}`).toEqual([...order].sort((a, b) => a - b))
      }
    }
  })

  it('offers Acxiom access through its form, listed before its postal address overseas', () => {
    expect(requestOptions(getBroker('acxiom-au')!, rules())).toEqual([
      { kind: 'stop_marketing', legalBasis: 'APP 7', channels: ['web_form', 'post'] },
      { kind: 'access', legalBasis: 'APP 12', channels: ['web_form', 'post'] },
    ])
  })

  it('offers a web form only for a kind the broker honours and the rule pack has a letter for', () => {
    const broker = getBroker(FIXTURE_BROKER.slug)!
    const withoutAccessLetter = { ...rules(), templates: { stop_marketing: 'au-app7', correction: 'au-app13' } }
    expect(requestOptions(broker, withoutAccessLetter).map((option) => option.kind)).toEqual([
      'stop_marketing',
      'correction',
    ])
    const honoursOne = { ...broker, honours: ['access' as const] }
    expect(requestOptions(honoursOne, rules())).toEqual([
      { kind: 'access', legalBasis: 'APP 12', channels: ['email', 'web_form', 'post'] },
    ])
  })

  it('offers a channel only for the kinds it takes: a form that takes stop-marketing alone is never offered for access', () => {
    expect(requestOptions(getBroker(FIXTURE_FORMS.slug)!, rules())).toEqual([
      // Only through its opt-out form.
      { kind: 'stop_marketing', legalBasis: 'APP 7', channels: ['web_form'] },
      // By email or post, and never through a form.
      { kind: 'access', legalBasis: 'APP 12', channels: ['email', 'post'] },
      // By email, or through its second form.
      { kind: 'correction', legalBasis: 'APP 13', channels: ['email', 'web_form'] },
    ])
  })

  it('does not offer a kind that no channel takes', () => {
    const entry = getRegistry().brokers.find((broker) => broker.slug === FIXTURE_FORMS.slug)!
    // As an edited file would have it: nothing takes access any more.
    entry.channels = entry.channels.filter((channel) => channel.type === 'web_form')
    expect(requestOptions(entry, rules()).map((option) => option.kind)).toEqual(['stop_marketing', 'correction'])
  })

  it('offers nothing for an entry nobody has checked', () => {
    expect(requestOptions(getBroker('us-epsilon')!, rules())).toEqual([])
  })
})

// The Brokers page lists every kind in an entry's `honours` under "What you
// can ask for". Each of them must be something the app can then prepare.
describe('every kind a shipped entry is listed as honouring', () => {
  const shipped = loadRegistry()
  const rules = shipped.rules.find((pack) => pack.regime === 'AU')!
  const verified = shipped.brokers.filter(isVerified)

  it('covers the thirteen verified entries', () => {
    expect(verified).toHaveLength(13)
  })

  it.each(verified.map((entry) => [entry.slug, entry] as const))('%s: can be prepared by at least one channel', (_slug, entry) => {
    const options = requestOptions(entry, rules)
    expect(entry.honours.length).toBeGreaterThan(0)

    for (const kind of entry.honours) {
      // `source` has no request of its own: the stop-marketing request asks for the source too.
      const asked = kind === 'source' ? 'stop_marketing' : kind
      const option = options.find((candidate) => candidate.kind === asked)
      expect(option, `${entry.slug} ${kind}`).toBeDefined()
      expect(option!.channels.length, `${entry.slug} ${kind}`).toBeGreaterThan(0)
      // It is offered by every channel the entry says takes that kind, and by no other.
      const taking = entry.channels.filter((channel) => channelTakes(channel, asked)).map((channel) => channel.type)
      expect([...option!.channels].sort(), `${entry.slug} ${kind}`).toEqual([...new Set(taking)].sort())
    }
    // And nothing is offered that the entry does not list.
    for (const option of options) expect(entry.honours, `${entry.slug} ${option.kind}`).toContain(option.kind)
  })
})

describe('prepareRequest', () => {
  it('needs a profile first', async () => {
    expect(await prepareRequest(vault, input())).toEqual({ ok: false, reason: 'no_profile' })
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('drafts the APP 7 letter to Equifax Australia Marketing Services by email', async () => {
    const profile = await createProfile(vault, MINIMAL_PROFILE)
    const mailbox = await getContactMailbox(vault, profile.id)

    const { result, request } = await prepared()
    expect(result.reopened).toBe(false)
    expect(request).toMatchObject({
      profileId: profile.id,
      brokerSlug: EQUIFAX,
      kind: 'stop_marketing',
      legalBasis: 'APP 7',
      channel: 'email',
      status: 'draft',
      templateId: 'au-app7',
      templateVersion: 1,
    })
    expect(request.refToken).toMatch(REF_PATTERN)

    const expected = auApp7.render({
      ref: request.refToken,
      date: TODAY,
      recipientName: EQUIFAX_LEGAL,
      fullName: FULL_NAME,
      contactEmail: PERSONA.email,
      responseDays: 30,
    })
    expect(request.letter).toEqual({
      recipient: { name: EQUIFAX_LEGAL, email: 'customercomplaintsAU@equifax.com' },
      subject: expected.subject,
      body: expected.body,
      templateBody: expected.body,
      identifierIds: [mailbox!.id],
      responseDays: 30,
      // What the letter carries, sealed with it.
      disclosed: [
        { label: 'Name', value: FULL_NAME },
        { label: 'Email', value: PERSONA.email },
      ],
    })
    expect(request.letter.body).toContain(`1 December 2026\n\nPrivacy Officer\n${EQUIFAX_LEGAL}\n\nDear Privacy Officer,`)
  })

  it('dates the letter with the day it is given', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { request } = await prepared({ today: '2026-12-02' })
    expect(request.letter.body.startsWith('2 December 2026\n')).toBe(true)
  })

  it('writes the access letter with only the name and the contact email unless more is chosen', async () => {
    const { details } = await fullProfile()
    const { request } = await prepared({ kind: 'access' })

    expect(request).toMatchObject({ kind: 'access', legalBasis: 'APP 12', templateId: 'au-app12', templateVersion: 1 })
    const expected = auApp12.render({
      ref: request.refToken,
      date: TODAY,
      recipientName: EQUIFAX_LEGAL,
      fullName: FULL_NAME,
      contactEmail: PERSONA.email,
      responseDays: 30,
    })
    expect(request.letter.subject).toBe(expected.subject)
    expect(request.letter.body).toBe(expected.body)
    expect(request.letter.identifierIds).toEqual([details.emails[0].id])
    for (const undisclosed of [PERSONA.address.line1, 'Paddington', '491', PERSONA.oldEmail, 'Ashgrove']) {
      expect(request.letter.body, undisclosed).not.toContain(undisclosed)
    }
  })

  it('lists the chosen details, in a fixed order, and records their IDs', async () => {
    const { details } = await fullProfile()
    const chosen = [details.addresses[0].id, details.phones[0].id, details.emails[1].id, details.formerNames[0].id]
    const { request } = await prepared({ kind: 'access', identifierIds: chosen })

    expect(request.letter.body).toContain(
      [
        'find my records:',
        '',
        `Name: ${FULL_NAME}`,
        `Former name: ${PERSONA.formerName}`,
        `Email: ${PERSONA.email}`,
        `Other email: ${PERSONA.oldEmail}`,
        'Phone: +61 491 570 156',
        'Address: 12 Banksia Street, Paddington QLD 4064, Australia',
        '',
        'Under Australian Privacy Principle 12.1',
      ].join('\n')
    )
    expect(request.letter.identifierIds).toEqual([
      details.emails[0].id,
      details.formerNames[0].id,
      details.emails[1].id,
      details.phones[0].id,
      details.addresses[0].id,
    ])
  })

  it('seals with a letter the list of details the template was given: the same labels, values and order', async () => {
    const { details } = await fullProfile()
    const chosen = [details.addresses[0].id, details.phones[0].id, details.emails[1].id, details.formerNames[0].id]
    const { request } = await prepared({ kind: 'access', identifierIds: chosen })

    expect(request.letter.disclosed).toEqual([
      { label: 'Name', value: FULL_NAME },
      { label: 'Former name', value: PERSONA.formerName },
      { label: 'Email', value: PERSONA.email },
      { label: 'Other email', value: PERSONA.oldEmail },
      { label: 'Phone', value: '+61 491 570 156' },
      { label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS },
    ])
    // Line for line what the letter says.
    expect(request.letter.body).toContain(
      `\n\n${request.letter.disclosed!.map((detail) => `${detail.label}: ${detail.value}`).join('\n')}\n\n`
    )
  })

  it('seals no list with a web-form draft: the person copies the values when they submit the form', async () => {
    const { details } = await fullProfile()
    const { request } = await prepared({ brokerSlug: 'experian-au', channel: 'web_form', identifierIds: [details.addresses[0].id] })
    expect(request.letter).not.toHaveProperty('disclosed')
  })

  it('ignores an identifier that is not on the profile, and does not list the contact email twice', async () => {
    const { details } = await fullProfile()
    const { request } = await prepared({ identifierIds: ['not-an-identifier', details.emails[0].id, details.emails[0].id] })
    expect(request.letter.identifierIds).toEqual([details.emails[0].id])
    expect(request.letter.body.match(/^Email: /gm)).toHaveLength(1)
    expect(request.letter.body).not.toContain('Other email')
  })

  it('does not put the middle name in the letter', async () => {
    await createProfile(vault, { ...MINIMAL_PROFILE, name: { ...MINIMAL_PROFILE.name, middleName: 'Obadiah' } })
    const { request } = await prepared()
    expect(request.letter.body).toContain(`Name: ${FULL_NAME}\n`)
    expect(request.letter.body).not.toContain('Obadiah')
  })

  it('addresses a letter for the post with the postal address from the registry', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { request } = await prepared({ channel: 'post' })
    expect(request.channel).toBe('post')
    expect(request.letter.recipient).toEqual({
      name: EQUIFAX_LEGAL,
      postalAddress: `${EQUIFAX_LEGAL}\nGPO Box 13294\nBRISBANE QLD 4001`,
    })
    expect(request.letter.body).toContain(`Privacy Officer\n${EQUIFAX_LEGAL}\nGPO Box 13294\nBRISBANE QLD 4001\n\nDear`)
  })

  it('writes to a postal address outside Australia as the registry gives it', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { request } = await prepared({ brokerSlug: FIXTURE_BROKER.slug, channel: 'post' })
    expect(request.letter.recipient.postalAddress).toBe(FIXTURE_BROKER.postalAddress)
    expect(request.letter.body).toContain(
      `Privacy Officer\n${FIXTURE_BROKER.legalName}\n1 Example Road\nLondon EC1A 1AA\nUnited Kingdom\n\nDear`
    )
  })

  it('asks which channel when the broker offers more than one, and refuses one it does not offer', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await prepareRequest(vault, input({ channel: undefined }))).toEqual({ ok: false, reason: 'channel_required' })
    expect(await prepareRequest(vault, input({ channel: 'web_form' }))).toEqual({
      ok: false,
      reason: 'channel_not_offered',
    })
    expect(await prepareRequest(vault, input({ channel: 'fax' }))).toEqual({ ok: false, reason: 'channel_not_offered' })
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('offers a kind only when the broker honours it and a letter exists for it', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    // Equifax's entry does not list `correction`; `source` has no letter of its own.
    for (const kind of ['correction', 'source', 'deletion', '']) {
      expect(await prepareRequest(vault, input({ kind })), kind).toEqual({ ok: false, reason: 'kind_not_offered' })
    }
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('writes the correction letter around what the person says is wrong', async () => {
    const { details } = await fullProfile()
    const { request } = await prepared({
      brokerSlug: FIXTURE_BROKER.slug,
      kind: 'correction',
      identifierIds: [details.addresses[0].id],
      correction: `  ${CORRECTION}\r\n`,
    })

    expect(request).toMatchObject({ kind: 'correction', legalBasis: 'APP 13', templateId: 'au-app13', channel: 'email' })
    const expected = auApp13.render({
      ref: request.refToken,
      date: TODAY,
      recipientName: FIXTURE_BROKER.legalName,
      fullName: FULL_NAME,
      contactEmail: PERSONA.email,
      responseDays: 30,
      identifiers: [
        { label: 'Name', value: FULL_NAME },
        { label: 'Email', value: PERSONA.email },
        { label: 'Address', value: '12 Banksia Street, Paddington QLD 4064, Australia' },
      ],
      correction: CORRECTION,
    })
    expect(request.letter.body).toBe(expected.body)
    expect(request.letter.body).toContain(`misleading:\n\n${CORRECTION}\n\nUnder Australian Privacy Principle 13.2`)
    expect(request.letter.identifierIds).toEqual([details.emails[0].id, details.addresses[0].id])
    expect(request.letter.recipient).toEqual({ name: FIXTURE_BROKER.legalName, email: FIXTURE_BROKER.email })
  })

  it('needs the correction text for a correction, within a limit', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const correction = (text: string | undefined) =>
      prepareRequest(vault, input({ brokerSlug: FIXTURE_BROKER.slug, kind: 'correction', correction: text }))
    expect(await correction(undefined)).toEqual({ ok: false, reason: 'correction_required' })
    expect(await correction(' \n\t ')).toEqual({ ok: false, reason: 'correction_required' })
    expect(await correction('x'.repeat(4001))).toEqual({ ok: false, reason: 'correction_too_long' })
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('prepares a web-form request with no letter, and records what was chosen for the form', async () => {
    const { profile, details } = await fullProfile()
    const chosen = [details.phones[0].id, details.addresses[0].id]
    const { request } = await prepared({ brokerSlug: 'experian-au', channel: undefined, identifierIds: chosen })

    expect(request).toMatchObject({
      profileId: profile.id,
      brokerSlug: 'experian-au',
      kind: 'stop_marketing',
      legalBasis: 'APP 7',
      channel: 'web_form',
      status: 'draft',
      templateId: 'web-form',
      templateVersion: 1,
    })
    expect(request.letter).toEqual({
      recipient: {
        name: 'Experian Australia',
        formUrl: 'https://www.experian.com.au/data-and-marketing/consumer-opt-out',
      },
      subject: '',
      body: '',
      identifierIds: [details.emails[0].id, details.phones[0].id, details.addresses[0].id],
      responseDays: 30,
    })
  })

  it('prepares an access request through a broker\'s web form, with no letter', async () => {
    const { details } = await fullProfile()
    const { request } = await prepared({ brokerSlug: 'liveramp-au', kind: 'access', channel: undefined })
    expect(request).toMatchObject({
      brokerSlug: 'liveramp-au',
      kind: 'access',
      legalBasis: 'APP 12',
      channel: 'web_form',
      status: 'draft',
      templateId: 'web-form',
      templateVersion: 1,
    })
    expect(request.letter).toEqual({
      recipient: {
        name: 'LiveRamp Australia',
        formUrl: 'https://submit-irm.trustarc.com/services/validation/5cd95301-1855-4698-8929-3b7e5e14750b',
      },
      subject: '',
      body: '',
      identifierIds: [details.emails[0].id],
      responseDays: 30,
    })
  })

  it('offers the web form beside the letter channels for every kind, and asks which', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    for (const kind of ['stop_marketing', 'access'] as const) {
      expect(
        await prepareRequest(vault, input({ brokerSlug: 'acxiom-au', kind, channel: undefined })),
        kind
      ).toEqual({ ok: false, reason: 'channel_required' })
    }
    const { request } = await prepared({ brokerSlug: 'acxiom-au', kind: 'access', channel: 'web_form' })
    expect(request).toMatchObject({ kind: 'access', legalBasis: 'APP 12', channel: 'web_form' })
    expect(request.letter.recipient.formUrl).toMatch(/^https:\/\/enterpriseot-privacy\.my\.onetrust\.com\/webform\//)
    const byPost = await prepared({ brokerSlug: 'acxiom-au', kind: 'stop_marketing', channel: 'post' })
    expect(byPost.request).toMatchObject({ kind: 'stop_marketing', channel: 'post', templateId: 'au-app7' })
  })

  it('keeps the correction text with a web-form correction, sealed, for the person to copy into the form', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { request } = await prepared({
      brokerSlug: 'liveramp-au',
      kind: 'correction',
      channel: 'web_form',
      correction: `  ${CORRECTION}\r\n`,
    })
    expect(request).toMatchObject({ kind: 'correction', legalBasis: 'APP 13', channel: 'web_form', templateId: 'web-form' })
    expect(request.letter).toMatchObject({ subject: '', body: '', correction: CORRECTION })
    expect(request.letter.templateBody).toBeUndefined()

    // Only inside the sealed column.
    const row = getDb().get<Record<string, unknown>>('SELECT * FROM requests WHERE id = ?', request.id)
    expect(JSON.stringify(row)).not.toContain('street number')
  })

  it('needs the correction text for a correction through a web form too', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const correction = (text: string | undefined) =>
      prepareRequest(vault, input({ brokerSlug: 'liveramp-au', kind: 'correction', channel: 'web_form', correction: text }))
    expect(await correction(undefined)).toEqual({ ok: false, reason: 'correction_required' })
    expect(await correction(' \n\t ')).toEqual({ ok: false, reason: 'correction_required' })
    expect(await correction('x'.repeat(4001))).toEqual({ ok: false, reason: 'correction_too_long' })
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('keeps no correction text with a request that is not a correction', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { request } = await prepared({
      brokerSlug: FIXTURE_BROKER.slug,
      kind: 'access',
      channel: 'web_form',
      correction: CORRECTION,
    })
    expect(request.letter.recipient).toEqual({ name: FIXTURE_BROKER.name, formUrl: FIXTURE_BROKER.formUrl })
    expect(request.letter).not.toHaveProperty('correction')
  })

  it('reopens the open draft for the same broker and kind instead of making another', async () => {
    const { details } = await fullProfile()
    const first = await prepared({ kind: 'access' })

    // Whatever is chosen the second time, the draft that exists is what comes back.
    const again = await prepareRequest(
      vault,
      input({ kind: 'access', channel: 'post', identifierIds: [details.addresses[0].id], today: '2026-12-02' })
    )
    expect(again).toEqual({ ok: true, id: first.result.id, reopened: true })
    expect(listRequestSummaries(vault)).toHaveLength(1)
    expect(await getRequest(vault, first.result.id)).toEqual(first.request)

    // Another kind, or another broker, is another request.
    const marketing = await prepared()
    const elsewhere = await prepared({ brokerSlug: FIXTURE_BROKER.slug, kind: 'access' })
    expect(new Set([first.result.id, marketing.result.id, elsewhere.result.id]).size).toBe(3)
    expect(new Set(listRequestSummaries(vault).map((summary) => summary.refToken)).size).toBe(3)
  })

  it('makes a new draft once the earlier one has been sent', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const first = await prepared()
    await markSent(vault, first.result.id, { sentDate: TODAY }, { today: TODAY, serverToday: TODAY })
    const second = await prepared()
    expect(second.result).toMatchObject({ reopened: false })
    expect(second.result.id).not.toBe(first.result.id)
    expect(second.request.refToken).not.toBe(first.request.refToken)
  })

  it('prepares a kind only by a channel that takes it, whatever the form sends', async () => {
    await fullProfile()
    const forms = (overrides: Partial<PrepareInput>) => prepareRequest(vault, input({ brokerSlug: FIXTURE_FORMS.slug, ...overrides }))

    // Access: never through a form, though the entry has two.
    expect(await forms({ kind: 'access', channel: 'web_form' })).toEqual({ ok: false, reason: 'channel_not_offered' })
    expect(await forms({ kind: 'access', channel: undefined })).toEqual({ ok: false, reason: 'channel_required' })
    // Stop marketing: not by email or post, which take other kinds only.
    expect(await forms({ kind: 'stop_marketing', channel: 'email' })).toEqual({ ok: false, reason: 'channel_not_offered' })
    expect(await forms({ kind: 'stop_marketing', channel: 'post' })).toEqual({ ok: false, reason: 'channel_not_offered' })
    // Correction: not by post.
    expect(await forms({ kind: 'correction', channel: 'post', correction: CORRECTION })).toEqual({
      ok: false,
      reason: 'channel_not_offered',
    })
    expect(listRequestSummaries(vault)).toEqual([])
  })

  it('takes each kind to the form that is for it, when an entry has more than one form', async () => {
    await fullProfile()
    // The one way stop-marketing goes: no channel needs to be named.
    const optOut = await prepared({ brokerSlug: FIXTURE_FORMS.slug, kind: 'stop_marketing', channel: undefined })
    expect(optOut.request).toMatchObject({ channel: 'web_form', kind: 'stop_marketing' })
    expect(optOut.request.letter.recipient).toEqual({ name: FIXTURE_FORMS.name, formUrl: FIXTURE_FORMS.optOutUrl })

    const correction = await prepared({
      brokerSlug: FIXTURE_FORMS.slug,
      kind: 'correction',
      channel: 'web_form',
      correction: CORRECTION,
    })
    expect(correction.request.letter.recipient).toEqual({ name: FIXTURE_FORMS.name, formUrl: FIXTURE_FORMS.correctUrl })

    const access = await prepared({ brokerSlug: FIXTURE_FORMS.slug, kind: 'access', channel: 'post' })
    expect(access.request.letter.recipient).toEqual({
      name: FIXTURE_FORMS.legalName,
      postalAddress: FIXTURE_FORMS.postalAddress,
    })
    expect(access.request.letter.body).toContain('PO Box 99\nSydney NSW 2000\n\nDear Privacy Officer,')
  })

  it('refuses an unknown broker', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await prepareRequest(vault, input({ brokerSlug: 'nobody' }))).toEqual({ ok: false, reason: 'unknown_broker' })
  })

  it('never prepares anything for an unverified entry, whatever is asked', async () => {
    await createProfile(vault, { ...MINIMAL_PROFILE, jurisdiction: 'US-CA' })
    // Epsilon's seed entry carries an email address nobody has checked.
    for (const channel of ['email', 'web_form', 'post', undefined]) {
      for (const kind of ['stop_marketing', 'access', 'correction']) {
        expect(
          await prepareRequest(vault, input({ brokerSlug: 'us-epsilon', kind, channel, correction: CORRECTION }))
        ).toEqual({ ok: false, reason: 'unverified' })
      }
    }
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('refuses a profile outside the places the broker covers', async () => {
    await createProfile(vault, { ...MINIMAL_PROFILE, jurisdiction: 'NZ-AUK' })
    expect(await prepareRequest(vault, input())).toEqual({ ok: false, reason: 'not_covered' })
  })

  it('takes where the letter goes from the registry files, not from the database copy', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    getBroker(EQUIFAX) // the first read copies the registry into the table
    const row = getDb().get<{ data: string }>('SELECT data FROM brokers WHERE slug = ?', EQUIFAX)
    const forged = { ...JSON.parse(row!.data), channels: [{ type: 'email', address: 'someone-else@example.test' }] }
    getDb().run('UPDATE brokers SET data = ? WHERE slug = ?', JSON.stringify(forged), EQUIFAX)

    const { request } = await prepared()
    expect(request.letter.recipient.email).toBe('customercomplaintsAU@equifax.com')
  })
})

describe('markSent', () => {
  const clock = { today: TODAY, serverToday: TODAY }

  async function draft(overrides: Partial<PrepareInput> = {}): Promise<string> {
    await createProfile(vault, MINIMAL_PROFILE)
    return (await prepared(overrides)).result.id
  }

  it('sets the due date 30 days after the sent date', async () => {
    const id = await draft()
    expect(await markSent(vault, id, { sentDate: '2026-12-01' }, clock)).toEqual({ ok: true })
    expect(await getRequest(vault, id)).toMatchObject({
      status: 'sent',
      sentAt: '2026-12-01',
      dueAt: '2026-12-31',
    })
  })

  it('accepts a sent date in the past', async () => {
    const id = await draft()
    expect(await markSent(vault, id, { sentDate: '2026-10-31' }, clock)).toEqual({ ok: true })
    expect((await getRequest(vault, id))?.dueAt).toBe('2026-11-30')
  })

  it('accepts a sent date up to a year back, and nothing older', async () => {
    const id = await draft()
    expect(await markSent(vault, id, { sentDate: '2025-11-30' }, clock)).toEqual({ ok: false, reason: 'too_old' })
    expect(await markSent(vault, id, { sentDate: '2019-06-01' }, clock)).toEqual({ ok: false, reason: 'too_old' })
    expect((await getRequest(vault, id))?.status).toBe('draft')
    expect(await markSent(vault, id, { sentDate: '2025-12-01' }, clock)).toEqual({ ok: true })
  })

  it('counts the year back from the person\'s own date', async () => {
    const id = await draft()
    const ahead = { today: '2026-12-02', serverToday: TODAY }
    expect(await markSent(vault, id, { sentDate: '2025-12-01' }, ahead)).toEqual({ ok: false, reason: 'too_old' })
    expect(await markSent(vault, id, { sentDate: '2025-12-02' }, ahead)).toEqual({ ok: true })
  })

  it('stores overdue nowhere: only the dates and the status', async () => {
    const id = await draft()
    await markSent(vault, id, { sentDate: '2026-10-31' }, clock)
    const row = getDb().get<Record<string, unknown>>('SELECT * FROM requests WHERE id = ?', id)
    expect(row?.status).toBe('sent')
    expect(Object.keys(row ?? {}).some((column) => column.includes('overdue'))).toBe(false)
  })

  it('refuses a sent date in the future or one that is not a date', async () => {
    const id = await draft()
    expect(await markSent(vault, id, { sentDate: '2026-12-03' }, clock)).toEqual({
      ok: false,
      reason: 'future_date',
    })
    expect(await markSent(vault, id, { sentDate: '03/12/2026' }, clock)).toEqual({
      ok: false,
      reason: 'invalid_date',
    })
    expect((await getRequest(vault, id))?.status).toBe('draft')
  })

  it('allows one day past the server\'s date and no more, whatever the device says', async () => {
    const id = await draft()
    // The person is a day ahead of a server in UTC: their today is fine.
    const ahead = { today: '2026-12-02', serverToday: TODAY }
    expect(await markSent(vault, id, { sentDate: '2026-12-03' }, ahead)).toEqual({ ok: false, reason: 'future_date' })
    expect(await markSent(vault, id, { sentDate: '2026-12-02' }, ahead)).toEqual({ ok: true })
  })

  it('snapshots the wording given, and refuses a letter that is empty, only white space or only invisible characters', async () => {
    const id = await draft()
    for (const body of ['', '   ', '\n\t \n', '\u200B', '\uFEFF', '\u00A0', ' \u200B\n\uFEFF\u00A0\u2060\u200D ']) {
      expect(await markSent(vault, id, { sentDate: TODAY, subject: 'A subject', body }, clock)).toEqual({
        ok: false,
        reason: 'empty_body',
      })
    }
    expect((await getRequest(vault, id))?.status).toBe('draft')

    expect(await markSent(vault, id, { sentDate: TODAY, subject: 'A subject', body: 'My own words.' }, clock)).toEqual({
      ok: true,
    })
    expect((await getRequest(vault, id))?.letter).toMatchObject({ subject: 'A subject', body: 'My own words.' })
  })

  it('records a web form as submitted, with the usual due date and no letter', async () => {
    const id = await draft({ brokerSlug: 'experian-au', channel: 'web_form' })
    expect(await markSent(vault, id, { sentDate: '2026-11-30', subject: 'Ignored', body: 'Ignored' }, clock)).toEqual({
      ok: true,
    })
    const request = await getRequest(vault, id)
    expect(request).toMatchObject({ status: 'sent', channel: 'web_form', sentAt: '2026-11-30', dueAt: '2026-12-30' })
    expect(request?.letter).toMatchObject({ subject: '', body: '' })
  })

  it('keeps the list sealed with the letter when the letter is recorded as sent', async () => {
    const { details } = await fullProfile()
    const { result } = await prepared({ identifierIds: [details.addresses[0].id] })
    await markSent(vault, result.id, { sentDate: TODAY }, clock)
    expect((await getRequest(vault, result.id))?.letter.disclosed).toEqual([
      { label: 'Name', value: FULL_NAME },
      { label: 'Email', value: PERSONA.email },
      { label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS },
    ])
  })

  it('records what the letter carried, not the profile as it is when the letter is marked sent', async () => {
    const { profile, details } = await fullProfile()
    const chosen = [details.addresses[0].id, details.phones[0].id, details.formerNames[0].id]
    const { result, request } = await prepared({ identifierIds: chosen })
    const inLetter = request.letter.disclosed
    expect(inLetter).toHaveLength(5)

    // Between writing the letter and sending it: a new address, a new name, and the phone and the former name gone.
    await replaceAddresses(vault, profile.id, [{ ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' }])
    await updateProfileName(vault, profile.id, { firstName: 'Zeb', lastName: PERSONA.lastName })
    await replacePhones(vault, profile.id, [])
    await replaceFormerNames(vault, profile.id, [])

    // Sent as it is, with the wording on screen.
    expect(
      await markSent(vault, result.id, { sentDate: TODAY, subject: request.letter.subject, body: request.letter.body }, clock)
    ).toEqual({ ok: true })

    const sent = (await getRequest(vault, result.id))!
    expect(sent.letter.disclosed).toEqual(inLetter)
    expect(sent.letter.disclosed).toEqual([
      { label: 'Name', value: FULL_NAME },
      { label: 'Former name', value: PERSONA.formerName },
      { label: 'Email', value: PERSONA.email },
      { label: 'Phone', value: '+61 491 570 156' },
      { label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS },
    ])
    // The record and the letter say the same thing, and neither has what the letter never carried.
    for (const detail of sent.letter.disclosed!) expect(sent.letter.body).toContain(`${detail.label}: ${detail.value}\n`)
    expect(JSON.stringify(sent.letter)).not.toMatch(/Wattle|Zeb Quartermaine/)
  })

  it('takes a web form\'s list when it is recorded as submitted: the values the person copied that day', async () => {
    const { profile, details } = await fullProfile()
    const { result } = await prepared({ brokerSlug: 'experian-au', channel: 'web_form', identifierIds: [details.addresses[0].id] })
    await replaceAddresses(vault, profile.id, [{ ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' }])

    await markSent(vault, result.id, { sentDate: TODAY }, clock)
    expect((await getRequest(vault, result.id))?.letter.disclosed).toEqual([
      { label: 'Name', value: FULL_NAME },
      { label: 'Email', value: PERSONA.email },
      { label: 'Address', value: '99 Wattle Road, Paddington QLD 4064, Australia' },
    ])
  })

  it('records no list for a letter that was drafted before lists were sealed with letters, sooner than guess one', async () => {
    const { details } = await fullProfile()
    const { result, request } = await prepared({ identifierIds: [details.addresses[0].id] })
    const older = { ...request.letter }
    delete older.disclosed
    await changeRequest(vault, request, { letter: older })

    expect(await markSent(vault, result.id, { sentDate: TODAY }, clock)).toEqual({ ok: true })
    expect((await getRequest(vault, result.id))?.letter).not.toHaveProperty('disclosed')
  })

  it('will not record as sent a draft whose broker is no longer a checked entry', async () => {
    const gone = await draft({ brokerSlug: FIXTURE_BROKER.slug })
    const registry = getRegistry()
    const entry = registry.brokers.find((broker) => broker.slug === FIXTURE_BROKER.slug)!

    entry.verification = { status: 'unverified', origin: 'A test' }
    expect(await markSent(vault, gone, { sentDate: TODAY }, clock)).toEqual({ ok: false, reason: 'broker_unverified' })

    registry.brokers.splice(registry.brokers.indexOf(entry), 1)
    expect(await markSent(vault, gone, { sentDate: TODAY }, clock)).toEqual({ ok: false, reason: 'broker_unverified' })
    expect((await getRequest(vault, gone))?.status).toBe('draft')
  })

  it('will not record as sent a draft whose channel the entry no longer gives', async () => {
    const id = await draft({ brokerSlug: FIXTURE_BROKER.slug })
    const entry = getRegistry().brokers.find((broker) => broker.slug === FIXTURE_BROKER.slug)!
    entry.channels = entry.channels.filter((channel) => channel.type !== 'email')
    expect(await markSent(vault, id, { sentDate: TODAY }, clock)).toEqual({ ok: false, reason: 'channel_gone' })
    expect((await getRequest(vault, id))?.status).toBe('draft')
  })

  it('still records a draft as sent when only the address has changed: the page warns, the person decides', async () => {
    const id = await draft({ brokerSlug: FIXTURE_BROKER.slug })
    const entry = getRegistry().brokers.find((broker) => broker.slug === FIXTURE_BROKER.slug)!
    entry.channels = entry.channels.map((channel) =>
      channel.type === 'email' ? { ...channel, address: 'requests@example.test' } : channel
    )
    expect(await markSent(vault, id, { sentDate: TODAY }, clock)).toEqual({ ok: true })
  })

  it('reports a request that is missing or already sent', async () => {
    const id = await draft()
    expect(await markSent(vault, 'missing', { sentDate: TODAY }, clock)).toEqual({
      ok: false,
      reason: 'not_found',
    })
    await markSent(vault, id, { sentDate: TODAY }, clock)
    expect(await markSent(vault, id, { sentDate: TODAY }, clock)).toEqual({
      ok: false,
      reason: 'not_draft',
    })
  })

  it('drops from the record a detail the person took out of the letter by hand', async () => {
    const { details } = await fullProfile()
    const { result, request } = await prepared({ identifierIds: [details.addresses[0].id, details.phones[0].id] })
    expect(request.letter.body).toContain(`Address: ${ADDRESS}\n`)
    const edited = request.letter.body.replace(`Address: ${ADDRESS}\n`, '')

    expect(
      await markSent(vault, result.id, { sentDate: TODAY, subject: request.letter.subject, body: edited }, clock)
    ).toEqual({ ok: true })

    const sent = (await getRequest(vault, result.id))!
    expect(sent.letter.body).toBe(edited)
    expect(sent.letter.disclosed).toEqual([
      { label: 'Name', value: FULL_NAME },
      { label: 'Email', value: PERSONA.email },
      { label: 'Phone', value: '+61 491 570 156' },
    ])
    expect(JSON.stringify(sent.letter.disclosed)).not.toContain('Banksia')
  })

  it('goes by the text that is sent: a detail taken out in a saved draft is dropped too, and one only reworded stays', async () => {
    const { details } = await fullProfile()
    const { result, request } = await prepared({ identifierIds: [details.addresses[0].id, details.phones[0].id] })
    const edited = request.letter.body
      .replace(`Phone: +61 491 570 156\n`, '')
      .replace(`Address: ${ADDRESS}`, 'I live at 12 Banksia Street,\nPaddington QLD 4064, Australia.')
    expect(await saveDraft(vault, result.id, { subject: request.letter.subject, body: edited })).toMatchObject({ ok: true })
    // Saving a draft changes no record: the list is settled when the letter is sent.
    expect((await getRequest(vault, result.id))?.letter.disclosed).toHaveLength(4)

    // Recorded as sent with no wording given: what is stored is what was sent.
    expect(await markSent(vault, result.id, { sentDate: TODAY }, clock)).toEqual({ ok: true })
    expect((await getRequest(vault, result.id))?.letter.disclosed).toEqual([
      { label: 'Name', value: FULL_NAME },
      { label: 'Email', value: PERSONA.email },
      { label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS },
    ])
  })

  describe('an address whose first line has a comma in it', () => {
    const UNIT_LINE = 'Unit 3, 7 Wattle Lane'
    const UNIT = 'Unit 3, 7 Wattle Lane, Paddington QLD 4064, Australia'
    // The street taken out by hand, the unit left: the letter no longer gives the address.
    const streetOut = (body: string) => body.replace(`Address: ${UNIT}`, 'Address: Unit 3, Paddington QLD 4064, Australia')

    async function unitLetter() {
      const { profile, details } = await fullProfile()
      await replaceAddresses(vault, profile.id, [{ ...PERSONA.address, id: details.addresses[0].id, line1: UNIT_LINE }])
      const { result, request } = await prepared({ identifierIds: [details.addresses[0].id] })
      expect(request.letter.body).toContain(`Address: ${UNIT}\n`)
      return { id: result.id, request }
    }

    it('is judged by its own first line, which the letter seals with its list', async () => {
      const { id, request } = await unitLetter()
      expect(request.letter.disclosed?.at(-1)).toEqual({
        label: 'Address',
        value: UNIT,
        address: { ...ADDRESS_FIELDS, line1: UNIT_LINE },
      })

      const body = streetOut(request.letter.body)
      expect(await markSent(vault, id, { sentDate: TODAY, subject: request.letter.subject, body }, clock)).toEqual({ ok: true })
      expect((await getRequest(vault, id))?.letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email'])
    })

    it('is read from its one line, as before, on a letter whose list was sealed before M4', async () => {
      const { id, request } = await unitLetter()
      const older = {
        ...request.letter,
        disclosed: request.letter.disclosed!.map(({ label, value }) => ({ label, value })),
      }
      await changeRequest(vault, request, { letter: older })
      const draft = (await getRequest(vault, id))!

      const body = streetOut(draft.letter.body)
      expect(await markSent(vault, id, { sentDate: TODAY, subject: draft.letter.subject, body }, clock)).toEqual({ ok: true })
      // The older reading takes "Unit 3" for the first line, so the address stays on the record.
      expect((await getRequest(vault, id))?.letter.disclosed).toEqual([
        { label: 'Name', value: FULL_NAME },
        { label: 'Email', value: PERSONA.email },
        { label: 'Address', value: UNIT },
      ])
    })
  })

  it('always records the name and the contact email: the letter is the person’s, and sent from that mailbox', async () => {
    const id = await draft()
    await markSent(vault, id, { sentDate: TODAY, subject: 'A subject', body: 'My own words.' }, clock)
    expect((await getRequest(vault, id))?.letter.disclosed).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
    ])
  })

  it('refuses the wording of a page that read the draft before it was changed elsewhere, and writes nothing', async () => {
    const { profile } = await fullProfile()
    const { result, request: asTabTwoReadIt } = await prepared()

    // In the first tab: the profile changes and the letter is written again.
    await updateProfileName(vault, profile.id, { firstName: 'Zeb', lastName: PERSONA.lastName })
    expect(await rewriteLetter(vault, result.id, clock)).toEqual({ ok: true })
    const rewritten = (await getRequest(vault, result.id))!
    expect(rewritten.letter.body).toContain('Name: Zeb Quartermaine')

    // The second tab still holds the older letter, and the version it read.
    const older = { subject: asTabTwoReadIt.letter.subject, body: asTabTwoReadIt.letter.body }
    expect(
      await markSent(vault, result.id, { sentDate: TODAY, ...older, version: asTabTwoReadIt.updatedAt }, clock)
    ).toEqual({ ok: false, reason: 'changed_elsewhere' })
    expect(await getRequest(vault, result.id)).toEqual(rewritten)
    expect(listRequestSummaries(vault)[0].events.map((event) => event.type)).toEqual(['created'])

    // A page that has read the request as it is now can send it.
    expect(
      await markSent(
        vault,
        result.id,
        { sentDate: TODAY, subject: rewritten.letter.subject, body: rewritten.letter.body, version: rewritten.updatedAt },
        clock
      )
    ).toEqual({ ok: true })
  })

  it('refuses to record a web form as submitted from a page that read it before it was changed', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { result, request } = await prepared({ brokerSlug: 'experian-au', channel: 'web_form' })
    await changeRequest(vault, request, { letter: { ...request.letter } })

    expect(await markSent(vault, result.id, { sentDate: TODAY, version: request.updatedAt }, clock)).toEqual({
      ok: false,
      reason: 'changed_elsewhere',
    })
    expect((await getRequest(vault, result.id))?.status).toBe('draft')
  })
})

describe('saveDraft', () => {
  const clock = { today: TODAY, serverToday: TODAY }

  it('replaces the subject and body of a draft, and gives back the version the next write must carry', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { result, request } = await prepared()

    const saved = await saveDraft(vault, result.id, { subject: 'Mine', body: 'My own words.' }, request.updatedAt)
    const stored = (await getRequest(vault, result.id))!
    expect(saved).toEqual({ ok: true, version: stored.updatedAt })
    expect(stored.letter).toMatchObject({ subject: 'Mine', body: 'My own words.', templateBody: request.letter.templateBody })

    // The same page saves again with the version it was given back.
    expect(await saveDraft(vault, result.id, { subject: 'Mine', body: 'More words.' }, stored.updatedAt)).toMatchObject({
      ok: true,
    })
  })

  it('refuses a page that read the draft before it was changed elsewhere, and writes nothing', async () => {
    const { profile } = await fullProfile()
    const { result, request: asTabTwoReadIt } = await prepared()
    await updateProfileName(vault, profile.id, { firstName: 'Zeb', lastName: PERSONA.lastName })
    await rewriteLetter(vault, result.id, clock)
    const rewritten = await getRequest(vault, result.id)

    expect(
      await saveDraft(vault, result.id, { subject: 'Older', body: asTabTwoReadIt.letter.body }, asTabTwoReadIt.updatedAt)
    ).toEqual({ ok: false, reason: 'changed_elsewhere' })
    expect(await getRequest(vault, result.id)).toEqual(rewritten)

    // A save in one tab is a change for the other tab, too.
    const first = await saveDraft(vault, result.id, { subject: 'First', body: 'First tab.' }, rewritten!.updatedAt)
    expect(first).toMatchObject({ ok: true })
    expect(await saveDraft(vault, result.id, { subject: 'Second', body: 'Second tab.' }, rewritten!.updatedAt)).toEqual({
      ok: false,
      reason: 'changed_elsewhere',
    })
    expect((await getRequest(vault, result.id))?.letter.subject).toBe('First')
  })

  it('is only for a draft letter', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const { result } = await prepared()
    const form = await prepared({ brokerSlug: 'experian-au', channel: 'web_form' })
    expect(await saveDraft(vault, form.result.id, { subject: 'A', body: 'B' })).toEqual({ ok: false, reason: 'not_draft' })
    expect(await saveDraft(vault, 'missing', { subject: 'A', body: 'B' })).toEqual({ ok: false, reason: 'not_found' })
    await markSent(vault, result.id, { sentDate: TODAY }, clock)
    expect(await saveDraft(vault, result.id, { subject: 'A', body: 'B' })).toEqual({ ok: false, reason: 'not_draft' })
  })
})

describe('rewriteLetter', () => {
  const clock = { today: '2026-12-03', serverToday: '2026-12-03' }

  async function movedHouse(overrides: Partial<PrepareInput> = {}) {
    const { profile, details } = await fullProfile()
    const { result, request } = await prepared({
      identifierIds: [details.addresses[0].id, details.phones[0].id],
      ...overrides,
    })
    await replaceAddresses(vault, profile.id, [{ ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' }])
    return { profile, details, id: result.id, request }
  }

  it('writes the letter and its list again from the template with the details as they are now', async () => {
    const { details, id, request } = await movedHouse()
    expect(await rewriteLetter(vault, id, clock)).toEqual({ ok: true })

    const identifiers = [
      { label: 'Name', value: FULL_NAME },
      { label: 'Email', value: PERSONA.email },
      { label: 'Phone', value: '+61 491 570 156' },
      { label: 'Address', value: NEW_ADDRESS, address: NEW_ADDRESS_FIELDS },
    ]
    const expected = auApp7.render({
      ref: request.refToken,
      // Written again today, on the person's own date.
      date: '2026-12-03',
      recipientName: EQUIFAX_LEGAL,
      fullName: FULL_NAME,
      contactEmail: PERSONA.email,
      identifiers,
      responseDays: 30,
    })
    const rewritten = (await getRequest(vault, id))!
    expect(rewritten.letter).toEqual({
      recipient: request.letter.recipient,
      subject: expected.subject,
      body: expected.body,
      templateBody: expected.body,
      identifierIds: [details.emails[0].id, details.phones[0].id, details.addresses[0].id],
      responseDays: 30,
      disclosed: identifiers,
    })
    expect(rewritten).toMatchObject({ status: 'draft', refToken: request.refToken, templateId: 'au-app7', templateVersion: 1 })
    expect(rewritten.letter.body).not.toContain('Banksia')

    // Sent now, the record is the new letter's.
    await markSent(vault, id, { sentDate: '2026-12-03' }, clock)
    expect((await getRequest(vault, id))?.letter.disclosed).toEqual(identifiers)
  })

  it('loses the changes the person made to the wording: the letter is the template\'s again', async () => {
    const { id } = await movedHouse()
    await saveDraft(vault, id, { subject: 'My own subject', body: 'Dear Sir,\n\nStop it.\n\nZ' })

    expect(await rewriteLetter(vault, id, clock)).toEqual({ ok: true })
    const letter = (await getRequest(vault, id))!.letter
    expect(letter.subject).not.toBe('My own subject')
    expect(letter.body).not.toContain('Stop it.')
    expect(letter.body).toBe(letter.templateBody)
    expect(letter.body).toContain(`Address: ${NEW_ADDRESS}\n`)
  })

  it('leaves out a chosen detail that has been taken off the profile, from the letter, the list and the IDs', async () => {
    const { profile, details, id } = await movedHouse()
    await replacePhones(vault, profile.id, [])

    expect(await rewriteLetter(vault, id, clock)).toEqual({ ok: true })
    const letter = (await getRequest(vault, id))!.letter
    expect(letter.disclosed).toEqual([
      { label: 'Name', value: FULL_NAME },
      { label: 'Email', value: PERSONA.email },
      { label: 'Address', value: NEW_ADDRESS, address: NEW_ADDRESS_FIELDS },
    ])
    expect(letter.identifierIds).toEqual([details.emails[0].id, details.addresses[0].id])
    expect(letter.body).not.toMatch(/Phone:/)
  })

  it('keeps the recipient the draft has, and the address at the top of a letter for the post', async () => {
    const { id, request } = await movedHouse({ channel: 'post' })
    expect(await rewriteLetter(vault, id, clock)).toEqual({ ok: true })
    const letter = (await getRequest(vault, id))!.letter
    expect(letter.recipient).toEqual(request.letter.recipient)
    expect(letter.body).toContain(`Privacy Officer\n${EQUIFAX_LEGAL}\nGPO Box 13294\nBRISBANE QLD 4001\n\nDear`)
  })

  it('writes a correction again around the same correction text', async () => {
    const { id } = await movedHouse({ brokerSlug: FIXTURE_BROKER.slug, kind: 'correction', correction: CORRECTION })
    expect(await rewriteLetter(vault, id, clock)).toEqual({ ok: true })
    const letter = (await getRequest(vault, id))!.letter
    expect(letter.body).toContain(`misleading:\n\n${CORRECTION}\n\nUnder Australian Privacy Principle 13.2`)
    expect(letter.body).toContain(`Address: ${NEW_ADDRESS}\n`)
    expect(letter.body).toBe(letter.templateBody)
  })

  it('changes nothing when the details are the ones the letter carries', async () => {
    const { details } = await fullProfile()
    const { result, request } = await prepared({ identifierIds: [details.addresses[0].id] })
    await saveDraft(vault, result.id, { subject: 'My own subject', body: 'My own words.' })

    expect(await rewriteLetter(vault, result.id, clock)).toEqual({ ok: false, reason: 'unchanged' })
    expect((await getRequest(vault, result.id))?.letter).toEqual({
      ...request.letter,
      subject: 'My own subject',
      body: 'My own words.',
    })
  })

  it('is only for a draft letter: not a sent request, a web form or a request that is not there', async () => {
    const { profile, details, id } = await movedHouse()
    await markSent(vault, id, { sentDate: '2026-12-03' }, clock)
    expect(await rewriteLetter(vault, id, clock)).toEqual({ ok: false, reason: 'not_draft' })
    expect((await getRequest(vault, id))?.letter.body).toContain(`Address: ${ADDRESS}\n`)

    const form = await prepared({ brokerSlug: 'experian-au', channel: 'web_form', identifierIds: [details.addresses[0].id] })
    await replacePhones(vault, profile.id, [])
    expect(await rewriteLetter(vault, form.result.id, clock)).toEqual({ ok: false, reason: 'no_letter' })
    expect(await rewriteLetter(vault, 'missing', clock)).toEqual({ ok: false, reason: 'not_found' })
  })

  it('cannot write again a correction whose text was not kept apart from the letter', async () => {
    const { id } = await movedHouse({ brokerSlug: FIXTURE_BROKER.slug, kind: 'correction', correction: CORRECTION })
    const request = (await getRequest(vault, id))!
    const older = { ...request.letter }
    delete older.correction
    await changeRequest(vault, request, { letter: older })

    expect(await rewriteLetter(vault, id, clock)).toEqual({ ok: false, reason: 'no_correction' })
    expect((await getRequest(vault, id))?.letter.body).toContain(`Address: ${ADDRESS}\n`)
  })
})
