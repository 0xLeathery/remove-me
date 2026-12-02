import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FULL_PROFILE,
  PERSONA,
  containsText,
  createTestVault,
  vault,
  type TestVault,
} from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails, replacePhones, type ProfileDetails } from '@/lib/db/repositories/identifiers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { changeRequest, getRequest } from '@/lib/db/repositories/requests'
import { getRegistry } from '@/lib/registry'
import { FIXTURE_BROKER, useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import { markComplaintSent, prepareComplaint } from '../complaint'
import { markSent, prepareRequest, type PrepareInput } from '../prepare'
import { OUTCOME_MAX_LENGTH, markLodged, regulatorComplaint, saveOutcome } from '../regulator'
import { recordReply } from '../replies'

let test: TestVault
let fixture: FixtureRegistry
let details: ProfileDetails
let profileId: string

/**
 * Request sent 1 September, overdue from 2 October. Complaint sent
 * 31 October, its answer due 30 November: overdue from 1 December, today.
 */
const SENT = '2026-09-01'
const COMPLAINED = '2026-10-31'
const TODAY = '2026-12-01'
const clock = { today: TODAY, serverToday: TODAY }
const at = (day: string) => ({ today: day, serverToday: day })
const EQUIFAX_LEGAL = 'Equifax Australia Marketing Services Pty Limited'

beforeEach(async () => {
  test = await createTestVault()
  fixture = useFixtureRegistry()
  profileId = (await createProfile(vault, FULL_PROFILE)).id
  details = await listProfileDetails(vault, profileId)
})

afterEach(() => {
  fixture.cleanup()
  test.cleanup()
})

async function sentRequest(overrides: Partial<PrepareInput> = {}): Promise<string> {
  const result = await prepareRequest(vault, {
    brokerSlug: 'equifax-marketing-au',
    kind: 'stop_marketing',
    channel: 'email',
    today: SENT,
    ...overrides,
  })
  if (!result.ok) throw new Error(result.reason)
  const sent = await markSent(vault, result.id, { sentDate: SENT }, at(SENT))
  if (!sent.ok) throw new Error(sent.reason)
  return result.id
}

/** A request whose complaint went on 31 October. */
async function complained(overrides: Partial<PrepareInput> = {}): Promise<string> {
  const id = await sentRequest(overrides)
  const prepared = await prepareComplaint(vault, id, {}, at(COMPLAINED))
  if (!prepared.ok) throw new Error(prepared.reason)
  const sent = await markComplaintSent(vault, id, { sentDate: COMPLAINED }, at(COMPLAINED))
  if (!sent.ok) throw new Error(sent.reason)
  return id
}

const text = (sheet: Awaited<ReturnType<typeof regulatorComplaint>>, id: string) => {
  if (!sheet.ok) throw new Error(sheet.reason)
  return sheet.sections.find((section) => section.id === id)!.text
}

describe('regulatorComplaint', () => {
  it('is refused before the complaint is overdue, and before there is a complaint at all', async () => {
    const id = await complained()
    // 30 November is the day the answer is due: not overdue yet.
    expect(await regulatorComplaint(vault, id, '2026-11-30')).toEqual({ ok: false, reason: 'not_ready' })
    expect((await regulatorComplaint(vault, id, TODAY)).ok).toBe(true)

    const noComplaint = await sentRequest({ kind: 'access' })
    expect(await regulatorComplaint(vault, noComplaint, '2027-06-01')).toEqual({ ok: false, reason: 'not_ready' })

    const drafted = await sentRequest({ brokerSlug: 'quantium-au' })
    await prepareComplaint(vault, drafted, {}, clock)
    expect(await regulatorComplaint(vault, drafted, '2027-06-01')).toEqual({ ok: false, reason: 'not_ready' })
    expect(await regulatorComplaint(vault, 'missing', TODAY)).toEqual({ ok: false, reason: 'not_found' })
  })

  it('is not opened by a complaint recorded as sent on the request\'s own day: that date is refused', async () => {
    // Sent on 1 September and overdue from 2 October. The complaint is prepared on 31 October.
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, at(COMPLAINED))

    // Dated the day of the request, its answer would have been "due" on 1 October and the regulator's step open at once.
    expect(await markComplaintSent(vault, id, { sentDate: SENT }, at(COMPLAINED))).toEqual({
      ok: false,
      reason: 'before_overdue',
      earliest: '2026-10-02',
    })
    expect(await regulatorComplaint(vault, id, COMPLAINED)).toEqual({ ok: false, reason: 'not_ready' })
    expect(await markLodged(vault, id, { date: COMPLAINED }, at(COMPLAINED))).toEqual({ ok: false, reason: 'not_ready' })
    expect((await getRequest(vault, id))?.complaintSentAt).toBeNull()
  })

  it('is not opened by a refusal dated before the complaint: that date is refused, and so is the step', async () => {
    const id = await complained()
    const day = at('2026-11-10')

    expect(await recordReply(vault, id, { kind: 'refused', date: '2026-10-30' }, day)).toEqual({
      ok: false,
      reason: 'before_latest',
      earliest: COMPLAINED,
    })
    expect((await getRequest(vault, id))?.status).toBe('sent')
    expect(await regulatorComplaint(vault, id, '2026-11-10')).toEqual({ ok: false, reason: 'not_ready' })

    // A refusal dated on or after the complaint is an answer to it, and opens the step at once.
    expect((await recordReply(vault, id, { kind: 'refused', date: COMPLAINED }, day)).ok).toBe(true)
    expect((await regulatorComplaint(vault, id, '2026-11-10')).ok).toBe(true)
  })

  it('goes by the dates for entries already recorded out of order: an early-dated refusal after the complaint opens nothing', async () => {
    const id = await complained()
    // As a build before this rule could record it: after the complaint, dated before it.
    await changeRequest(vault, (await getRequest(vault, id))!, {
      status: 'refused',
      event: { type: 'refused', occurredAt: '2026-10-30' },
    })

    expect(await regulatorComplaint(vault, id, '2026-11-10')).toEqual({ ok: false, reason: 'not_ready' })
    expect(await markLodged(vault, id, { date: '2026-11-10' }, at('2026-11-10'))).toEqual({ ok: false, reason: 'not_ready' })
    // The complaint's own due date (30 November) still opens it, the day after.
    expect(await regulatorComplaint(vault, id, '2026-11-30')).toEqual({ ok: false, reason: 'not_ready' })
    expect((await regulatorComplaint(vault, id, TODAY)).ok).toBe(true)
  })

  it('fills every section the regulator asks for from the request and its timeline', async () => {
    const id = await complained()
    const request = (await getRequest(vault, id))!
    const sheet = await regulatorComplaint(vault, id, TODAY)
    if (!sheet.ok) throw new Error(sheet.reason)

    expect(sheet.sections.map((section) => section.id)).toEqual([
      'name',
      'contact',
      'organisation',
      'happened',
      'complaint',
      'references',
      'action',
      'outcome',
      'abn',
    ])
    expect(text(sheet, 'name')).toBe('Zebediah Quartermaine')
    expect(text(sheet, 'contact')).toBe(`Email: ${PERSONA.email}`)
    expect(text(sheet, 'organisation')).toBe(`${EQUIFAX_LEGAL}\nWebsite: equifax.com.au`)
    expect(text(sheet, 'happened')).toBe(
      [
        `On 1 September 2026 I sent ${EQUIFAX_LEGAL} a request under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth), asking it to stop using or disclosing my personal information for direct marketing and to tell me the source of that information. I sent it by email to customercomplaintsAU@equifax.com. The reference on my request is ${request.refToken}.`,
        'On 31 October 2026 I sent it a written privacy complaint about this, by email to customercomplaintsAU@equifax.com.',
        'I have not received a response to my complaint in the 30 days I gave it.',
      ].join('\n\n')
    )
    expect(text(sheet, 'complaint')).toContain(`Subject: ${request.letter.complaint!.subject}\n\n${request.letter.complaint!.body}\n\nIts response:`)
    expect(text(sheet, 'references')).toContain(request.refToken)
    expect(text(sheet, 'action')).toBe('None that I know of.')
    expect(text(sheet, 'outcome')).toContain(`I want ${EQUIFAX_LEGAL} to stop using or disclosing`)
    expect(sheet).toMatchObject({
      lodged: false,
      regulator: 'OAIC',
      formUrl: 'https://webform.oaic.gov.au/prod?entitytype=Complaint&layoutcode=ComplaintWF',
      schemesUrl: 'https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us',
      responseDays: 30,
      ref: request.refToken,
    })
  })

  it('gives contact details beyond the email only when the request disclosed them, as it disclosed them', async () => {
    const id = await complained({ identifierIds: [details.phones[0].id, details.formerNames[0].id, details.emails[1].id] })
    await replacePhones(vault, profileId, [{ number: '+61491570199' }])

    const sheet = await regulatorComplaint(vault, id, TODAY)
    expect(text(sheet, 'contact')).toBe(`Email: ${PERSONA.email}\nPhone: +61 491 570 156`)
    // Not contact details: a former name and an old mailbox stay out.
    const everything = sheet.ok ? sheet.sections.filter((section) => section.id !== 'complaint').map((section) => section.text).join('\n') : ''
    expect(everything).not.toContain(PERSONA.oldEmail)
    expect(everything).not.toContain('Ashgrove')
    expect(everything).not.toContain('Banksia')
  })

  it('tells the replies that were recorded, with their notes, and the answer to the complaint', async () => {
    const id = await sentRequest()
    await recordReply(vault, id, { kind: 'acknowledged', date: '2026-09-03', note: 'An automatic reply.' }, clock)
    await recordReply(vault, id, { kind: 'refused', date: '2026-09-20', note: 'They said they hold nothing.' }, clock)
    await prepareComplaint(vault, id, { reason: 'Their letters still arrive.' }, at(COMPLAINED))
    await markComplaintSent(vault, id, { sentDate: COMPLAINED }, at(COMPLAINED))
    // Not ready on the strength of the first refusal: that one led to the complaint.
    expect(await regulatorComplaint(vault, id, '2026-11-10')).toEqual({ ok: false, reason: 'not_ready' })

    await recordReply(vault, id, { kind: 'refused', date: '2026-11-09', note: 'They repeated their answer.' }, clock)
    // Ready at once: the organisation has answered the complaint, and not to the person's satisfaction.
    const sheet = await regulatorComplaint(vault, id, '2026-11-10')
    expect(text(sheet, 'happened')).toContain(
      [
        'On 3 September 2026 it acknowledged my request. My note: An automatic reply.',
        'On 20 September 2026 it refused my request. My note: They said they hold nothing.',
        'On 31 October 2026 I sent it a written privacy complaint about this, by email to customercomplaintsAU@equifax.com.',
        'On 9 November 2026 it responded to my complaint, and its response does not resolve it. My note: They repeated their answer.',
      ].join('\n\n')
    )
    expect(text(sheet, 'action')).toContain('On 3 September 2026 it acknowledged my request.')
    expect(text(sheet, 'complaint')).toContain('Their letters still arrive.')
    expect(text(sheet, 'complaint')).toMatch(/Its response:\n\nOn 9 November 2026 it responded to my complaint/)
  })

  it('says how a web-form request was sent, and where its complaint went', async () => {
    const id = await complained({ brokerSlug: FIXTURE_BROKER.slug, channel: 'web_form' })
    const sheet = await regulatorComplaint(vault, id, TODAY)
    expect(text(sheet, 'happened')).toContain(`I sent it through its own web form (${FIXTURE_BROKER.formUrl}).`)
    expect(text(sheet, 'happened')).toContain(`a written privacy complaint about this, by email to ${FIXTURE_BROKER.email}.`)
    expect(text(sheet, 'organisation')).toBe(`${FIXTURE_BROKER.legalName}\nWebsite: example.test`)
  })

  it('still names the organisation when its entry has left the registry', async () => {
    const id = await complained({ brokerSlug: FIXTURE_BROKER.slug })
    const registry = getRegistry()
    registry.brokers.splice(
      registry.brokers.findIndex((broker) => broker.slug === FIXTURE_BROKER.slug),
      1
    )
    expect(text(await regulatorComplaint(vault, id, TODAY), 'organisation')).toBe(FIXTURE_BROKER.legalName)
  })
})

describe('saveOutcome', () => {
  it('keeps the person\'s own outcome, sealed, and gives it back in its section', async () => {
    const id = await complained()
    expect(await saveOutcome(vault, id, ' I want the quokka list destroyed and an apology.\r\n', clock)).toEqual({ ok: true })
    expect((await getRequest(vault, id))?.letter.regulatorOutcome).toBe('I want the quokka list destroyed and an apology.')
    expect(text(await regulatorComplaint(vault, id, TODAY), 'outcome')).toBe('I want the quokka list destroyed and an apology.')
    expect(containsText(test.fileBytes(), 'quokka')).toBe(false)
  })

  it('goes back to the default wording when it is emptied', async () => {
    const id = await complained()
    await saveOutcome(vault, id, 'Mine.', clock)
    expect(await saveOutcome(vault, id, '  ', clock)).toEqual({ ok: true })
    expect((await getRequest(vault, id))?.letter).not.toHaveProperty('regulatorOutcome')
    expect(text(await regulatorComplaint(vault, id, TODAY), 'outcome')).toContain(`I want ${EQUIFAX_LEGAL} to`)
  })

  it('is limited in length, and refused before the regulator\'s complaint can be prepared', async () => {
    const id = await complained()
    expect(OUTCOME_MAX_LENGTH).toBe(2000)
    expect(await saveOutcome(vault, id, 'x'.repeat(2001), clock)).toEqual({ ok: false, reason: 'too_long' })
    expect(await saveOutcome(vault, id, 'Mine.', at('2026-11-30'))).toEqual({ ok: false, reason: 'not_ready' })
    expect(await saveOutcome(vault, 'missing', 'Mine.', clock)).toEqual({ ok: false, reason: 'not_found' })
  })
})

describe('markLodged', () => {
  it('moves the request to "escalated" with an event', async () => {
    const id = await complained()
    expect(await markLodged(vault, id, { date: TODAY }, clock)).toEqual({ ok: true })
    expect(await getRequest(vault, id)).toMatchObject({ status: 'escalated', complaintSentAt: COMPLAINED })
    expect((await listRequestEvents(vault, id)).at(-1)).toMatchObject({ type: 'escalated', occurredAt: TODAY })
  })

  it('is refused before the complaint is overdue, and uses the person\'s own date to decide', async () => {
    const id = await complained()
    expect(await markLodged(vault, id, { date: '2026-11-30' }, at('2026-11-30'))).toEqual({ ok: false, reason: 'not_ready' })
    // A person a day ahead of the server is already on 1 December.
    expect(await markLodged(vault, id, { date: TODAY }, { today: TODAY, serverToday: '2026-11-30' })).toEqual({ ok: true })
  })

  it('is refused without a sent complaint, and for a date that cannot be right', async () => {
    const plain = await sentRequest({ kind: 'access' })
    expect(await markLodged(vault, plain, { date: TODAY }, clock)).toEqual({ ok: false, reason: 'not_ready' })

    const id = await complained()
    expect(await markLodged(vault, id, { date: '2026-12-03' }, clock)).toEqual({ ok: false, reason: 'future_date' })
    expect(await markLodged(vault, id, { date: '2026-10-30' }, clock)).toEqual({ ok: false, reason: 'before_complaint' })
    expect(await markLodged(vault, id, { date: '' }, clock)).toEqual({ ok: false, reason: 'invalid_date' })
    expect(await markLodged(vault, 'missing', { date: TODAY }, clock)).toEqual({ ok: false, reason: 'not_found' })
    expect((await getRequest(vault, id))?.status).toBe('sent')
  })

  it('is refused for a date before the latest thing recorded: the refusal of the complaint', async () => {
    const id = await complained()
    await recordReply(vault, id, { kind: 'refused', date: '2026-11-20' }, clock)

    expect(await markLodged(vault, id, { date: '2026-11-19' }, clock)).toEqual({
      ok: false,
      reason: 'before_latest',
      earliest: '2026-11-20',
    })
    expect((await getRequest(vault, id))?.status).toBe('refused')
    expect(await markLodged(vault, id, { date: '2026-11-20' }, clock)).toEqual({ ok: true })

    // And what is recorded once it is with the regulator runs forward from the day it was lodged.
    expect(await recordReply(vault, id, { kind: 'completed', date: '2026-11-19' }, clock)).toEqual({
      ok: false,
      reason: 'before_latest',
      earliest: '2026-11-20',
    })
  })

  it('happens once; the sheet stays readable afterwards, and the request can then be completed or closed', async () => {
    const id = await complained()
    await markLodged(vault, id, { date: TODAY }, clock)
    expect(await markLodged(vault, id, { date: TODAY }, clock)).toEqual({ ok: false, reason: 'not_ready' })

    const sheet = await regulatorComplaint(vault, id, TODAY)
    expect(sheet).toMatchObject({ ok: true, lodged: true, lodgedOn: TODAY })
    expect(await saveOutcome(vault, id, 'Mine.', clock)).toEqual({ ok: false, reason: 'not_ready' })

    expect(await recordReply(vault, id, { kind: 'completed', date: TODAY }, clock)).toEqual({ ok: true, status: 'completed' })
    expect(await regulatorComplaint(vault, id, TODAY)).toMatchObject({ ok: true, lodged: true })
  })
})
