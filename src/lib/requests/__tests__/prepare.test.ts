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
import { getContactMailbox, listProfileDetails, type ProfileDetails } from '@/lib/db/repositories/identifiers'
import { createProfile, type Profile } from '@/lib/db/repositories/profiles'
import { getRequest, listRequestSummaries } from '@/lib/db/repositories/requests'
import { getBroker, getRulePack } from '@/lib/registry'
import { FIXTURE_BROKER, useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import { markSent, prepareRequest, requestOptions, type PrepareInput } from '../prepare'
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

  it('offers a web form only for stopping marketing, beside the letter channels', () => {
    expect(requestOptions(getBroker(FIXTURE_BROKER.slug)!, rules())).toEqual([
      { kind: 'stop_marketing', legalBasis: 'APP 7', channels: ['email', 'post', 'web_form'] },
      { kind: 'access', legalBasis: 'APP 12', channels: ['email', 'post'] },
      { kind: 'correction', legalBasis: 'APP 13', channels: ['email', 'post'] },
    ])
  })

  it('offers nothing for an entry nobody has checked', () => {
    expect(requestOptions(getBroker('us-epsilon')!, rules())).toEqual([])
  })
})

describe('prepareRequest', () => {
  it('needs a profile first', async () => {
    expect(await prepareRequest(vault, input())).toEqual({ ok: false, reason: 'no_profile' })
    expect(listRequestSummaries()).toHaveLength(0)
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
    expect(listRequestSummaries()).toHaveLength(0)
  })

  it('offers a kind only when the broker honours it and a letter exists for it', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    // Equifax's entry does not list `correction`; `source` has no letter of its own.
    for (const kind of ['correction', 'source', 'deletion', '']) {
      expect(await prepareRequest(vault, input({ kind })), kind).toEqual({ ok: false, reason: 'kind_not_offered' })
    }
    expect(listRequestSummaries()).toHaveLength(0)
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
    expect(listRequestSummaries()).toHaveLength(0)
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

  it('offers a web form only for stopping marketing', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(
      await prepareRequest(vault, input({ brokerSlug: FIXTURE_BROKER.slug, kind: 'access', channel: 'web_form' }))
    ).toEqual({ ok: false, reason: 'channel_not_offered' })
    const { request } = await prepared({ brokerSlug: FIXTURE_BROKER.slug, channel: 'web_form' })
    expect(request.letter.recipient).toEqual({ name: FIXTURE_BROKER.name, formUrl: FIXTURE_BROKER.formUrl })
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
    expect(listRequestSummaries()).toHaveLength(1)
    expect(await getRequest(vault, first.result.id)).toEqual(first.request)

    // Another kind, or another broker, is another request.
    const marketing = await prepared()
    const elsewhere = await prepared({ brokerSlug: FIXTURE_BROKER.slug, kind: 'access' })
    expect(new Set([first.result.id, marketing.result.id, elsewhere.result.id]).size).toBe(3)
    expect(new Set(listRequestSummaries().map((summary) => summary.refToken)).size).toBe(3)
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
    expect(listRequestSummaries()).toHaveLength(0)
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

  it('snapshots the wording given, and refuses a letter that is empty or only white space', async () => {
    const id = await draft()
    for (const body of ['', '   ', '\n\t \n']) {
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
})
