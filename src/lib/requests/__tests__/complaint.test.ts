import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FULL_PROFILE,
  PERSONA,
  containsText,
  createTestVault,
  vault,
  type TestVault,
} from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails, replaceAddresses, type ProfileDetails } from '@/lib/db/repositories/identifiers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { changeRequest, getRequest, type RequestRecord } from '@/lib/db/repositories/requests'
import { getBroker, getRegistry, getRulePack } from '@/lib/registry'
import { FIXTURE_BROKER, useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import {
  checkComplaintRecipient,
  complaintDetails,
  complaintRecipient,
  discardComplaint,
  markComplaintSent,
  prepareComplaint,
  saveComplaintDraft,
  staleComplaintReply,
  updateComplaintRecipient,
} from '../complaint'
import { markSent, prepareRequest, saveDraft, type PrepareInput } from '../prepare'
import { recordReply } from '../replies'
import { auComplaint } from '../templates/au-complaint'

let test: TestVault
let fixture: FixtureRegistry
let details: ProfileDetails
let profileId: string

/** The request was sent on 31 October, 31 days before today: one day overdue. */
const SENT = '2026-10-31'
const TODAY = '2026-12-01'
const clock = { today: TODAY, serverToday: TODAY }
const EQUIFAX = 'equifax-marketing-au'
const EQUIFAX_LEGAL = 'Equifax Australia Marketing Services Pty Limited'
const EQUIFAX_EMAIL = 'customercomplaintsAU@equifax.com'
const ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'
// A letter's list keeps each address's own first line, place and postcode beside its one line (as-sent.ts).
const ADDRESS_FIELDS = { line1: '12 Banksia Street', locality: 'Paddington', postcode: '4064' }
const REASON = 'You said you hold nothing about me, but your marketing letters keep arriving.'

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

async function sentRequest(overrides: Partial<PrepareInput> = {}, sentDate = SENT): Promise<string> {
  const result = await prepareRequest(vault, {
    brokerSlug: EQUIFAX,
    kind: 'stop_marketing',
    channel: 'email',
    today: sentDate,
    ...overrides,
  })
  if (!result.ok) throw new Error(result.reason)
  const sent = await markSent(vault, result.id, { sentDate }, { today: sentDate, serverToday: sentDate })
  if (!sent.ok) throw new Error(sent.reason)
  return result.id
}

const stored = async (id: string): Promise<RequestRecord> => (await getRequest(vault, id))!

describe('prepareComplaint', () => {
  it('writes the complaint for an overdue request, to the same recipient by the same channel', async () => {
    const id = await sentRequest()
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: true })

    const request = await stored(id)
    const ref = request.refToken
    expect(request.letter.complaint).toEqual({
      templateId: 'au-complaint',
      templateVersion: 1,
      channel: 'email',
      recipient: { name: EQUIFAX_LEGAL, email: EQUIFAX_EMAIL },
      subject: `Privacy complaint about my request of 31 October 2026 (ref ${ref})`,
      body: auComplaint.render({
        ref,
        date: TODAY,
        recipientName: EQUIFAX_LEGAL,
        fullName: 'Zebediah Quartermaine',
        contactEmail: PERSONA.email,
        identifiers: [
          { label: 'Name', value: 'Zebediah Quartermaine' },
          { label: 'Email', value: PERSONA.email },
        ],
        kind: 'stop_marketing',
        sentDate: SENT,
        basis: { type: 'no_response', daysPassed: 30 },
        responseDays: 30,
      })!.body,
      templateBody: request.letter.complaint!.body,
      basis: 'no_response',
      responseDays: 30,
    })
    // Still the same request, in the same state: the complaint is a draft kept with it.
    expect(request).toMatchObject({ status: 'sent', complaintSentAt: null, complaintDueAt: null })
    expect((await listRequestEvents(vault, id)).map((event) => event.type)).toEqual(['created', 'sent'])
  })

  it('says how long has passed without claiming a day that is not over yet', async () => {
    // Sent 31 days ago: 31 days have passed, so "more than 30" is true and "more than 31" would not be.
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, clock)
    expect((await stored(id)).letter.complaint?.body).toContain('More than 30 days have passed since then')

    const older = await sentRequest({ kind: 'access' }, '2026-09-01')
    await prepareComplaint(vault, older, {}, clock)
    expect((await stored(older)).letter.complaint?.body).toContain('More than 90 days have passed since then')
  })

  it('gives the right principle for an access request, and takes the response time from the rule pack', async () => {
    const id = await sentRequest({ kind: 'access' })
    await prepareComplaint(vault, id, {}, clock)
    const body = (await stored(id)).letter.complaint!.body
    expect(body).toContain('under Australian Privacy Principle 12.1 in Schedule 1')
    expect(body).toContain('asking you to give me access to the personal information you hold about me.')
    expect(body).toContain(`within ${getRulePack('AU')!.complaint_response_days} days of the date of this letter`)
  })

  it('discloses exactly what the request disclosed when it was sent, whatever the profile says now', async () => {
    const id = await sentRequest({ identifierIds: [details.addresses[0].id] })
    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' },
    ])

    await prepareComplaint(vault, id, {}, clock)
    const body = (await stored(id)).letter.complaint!.body
    expect(body).toContain(`Name: Zebediah Quartermaine\nEmail: ${PERSONA.email}\nAddress: ${ADDRESS}\n\nI am writing to make`)
    expect(body).not.toContain('Wattle')
    expect(body).not.toContain(PERSONA.oldEmail)
    expect(body).not.toMatch(/Phone:|Former name:/)
  })

  it('discloses what the letter carried when the profile was edited between writing the letter and sending it', async () => {
    const prepared = await prepareRequest(vault, {
      brokerSlug: EQUIFAX,
      kind: 'stop_marketing',
      channel: 'email',
      identifierIds: [details.addresses[0].id],
      today: SENT,
    })
    if (!prepared.ok) throw new Error(prepared.reason)
    // The letter is written with 12 Banksia Street. The profile then changes, and the letter is sent as it is.
    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' },
    ])
    expect(await markSent(vault, prepared.id, { sentDate: SENT }, { today: SENT, serverToday: SENT })).toEqual({ ok: true })

    const sent = await stored(prepared.id)
    expect(sent.letter.body).toContain(`Address: ${ADDRESS}\n`)
    expect(sent.letter.disclosed).toContainEqual({ label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS })

    await prepareComplaint(vault, prepared.id, {}, clock)
    const body = (await stored(prepared.id)).letter.complaint!.body
    expect(body).toContain(`Name: Zebediah Quartermaine\nEmail: ${PERSONA.email}\nAddress: ${ADDRESS}\n\nI am writing to make`)
    expect(body).not.toContain('Wattle')
  })

  it('gives only the name and the contact email for a request sent before snapshots were kept', async () => {
    const id = await sentRequest({ identifierIds: [details.addresses[0].id, details.phones[0].id] })
    const request = await stored(id)
    const older = { ...request.letter }
    delete older.disclosed
    await changeRequest(vault, request, { letter: older })

    await prepareComplaint(vault, id, {}, clock)
    const body = (await stored(id)).letter.complaint!.body
    expect(body).toContain(`Name: Zebediah Quartermaine\nEmail: ${PERSONA.email}\n\nI am writing to make`)
    expect(body).not.toMatch(/Address:|Phone:/)
  })

  it('is not offered for a request that is not overdue or refused, and the server refuses it', async () => {
    const id = await sentRequest({}, '2026-11-02')
    // Sent 29 days ago, due tomorrow.
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: false, reason: 'not_offered' })
    // On the due date itself it is not overdue either.
    expect(await prepareComplaint(vault, id, {}, { today: '2026-12-02', serverToday: TODAY })).toEqual({
      ok: false,
      reason: 'not_offered',
    })
    expect((await stored(id)).letter.complaint).toBeUndefined()

    const draft = await prepareRequest(vault, { brokerSlug: EQUIFAX, kind: 'access', channel: 'email', today: TODAY })
    if (!draft.ok) throw new Error(draft.reason)
    expect(await prepareComplaint(vault, draft.id, {}, clock)).toEqual({ ok: false, reason: 'not_offered' })
    expect(await prepareComplaint(vault, 'missing', {}, clock)).toEqual({ ok: false, reason: 'not_found' })
  })

  it('is refused for a request that is completed or closed, however old', async () => {
    const id = await sentRequest()
    await recordReply(vault, id, { kind: 'completed', date: TODAY }, clock)
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: false, reason: 'not_offered' })
  })

  it('uses the person\'s own date to decide what is overdue', async () => {
    // Due on 1 December. A person a day ahead of the server is on 2 December: overdue for them.
    const id = await sentRequest({}, '2026-11-01')
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: false, reason: 'not_offered' })
    expect(await prepareComplaint(vault, id, {}, { today: '2026-12-02', serverToday: TODAY })).toEqual({
      ok: true,
      created: true,
    })
  })

  it('needs the person\'s reason for a refused request, and carries it with the date of the refusal', async () => {
    const id = await sentRequest({}, '2026-11-20')
    await recordReply(vault, id, { kind: 'refused', date: '2026-11-25', note: 'They said no.' }, clock)

    for (const reason of [undefined, '', '  \n ']) {
      expect(await prepareComplaint(vault, id, { reason }, clock)).toEqual({ ok: false, reason: 'reason_required' })
    }
    expect(await prepareComplaint(vault, id, { reason: 'x'.repeat(2001) }, clock)).toEqual({
      ok: false,
      reason: 'reason_too_long',
    })
    expect((await stored(id)).letter.complaint).toBeUndefined()

    expect(await prepareComplaint(vault, id, { reason: `  ${REASON}\r\n` }, clock)).toEqual({ ok: true, created: true })
    const complaint = (await stored(id)).letter.complaint!
    expect(complaint).toMatchObject({ basis: 'unsatisfactory', reason: REASON })
    expect(complaint.body).toContain(
      `You responded on 25 November 2026, but your response does not resolve my request: ${REASON}\n\nTo resolve this complaint`
    )
    expect(complaint.body).not.toContain('I have not received a response')
    expect((await stored(id)).status).toBe('refused')
  })

  it('does not say "no response" about a broker that did respond: an acknowledged request that is overdue needs a reason too', async () => {
    const id = await sentRequest()
    await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-03' }, clock)

    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: false, reason: 'reason_required' })
    expect(await prepareComplaint(vault, id, { reason: REASON }, clock)).toEqual({ ok: true, created: true })
    expect((await stored(id)).letter.complaint!.body).toContain(
      `You responded on 3 November 2026, but your response does not resolve my request: ${REASON}`
    )
  })

  it('opens the complaint that is already there instead of writing another', async () => {
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, clock)
    await saveComplaintDraft(vault, id, { subject: 'Mine', body: 'My own complaint.' })

    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: false })
    expect((await stored(id)).letter.complaint).toMatchObject({ subject: 'Mine', body: 'My own complaint.' })
  })

  it('keeps the complaint and the reason out of the database file', async () => {
    const id = await sentRequest({}, '2026-11-20')
    await recordReply(vault, id, { kind: 'refused', date: '2026-11-25' }, clock)
    await prepareComplaint(vault, id, { reason: 'The platypus defence does not apply to me.' }, clock)
    const bytes = test.fileBytes()
    for (const secret of ['platypus', 'privacy complaint', PERSONA.lastName, PERSONA.email]) {
      expect(containsText(bytes, secret), secret).toBe(false)
    }
  })
})

describe('staleComplaintReply', () => {
  const sent = { type: 'sent', occurredAt: SENT }
  const noResponse = { basis: 'no_response' } as const

  it('is nothing while no reply from the organisation is recorded', () => {
    expect(staleComplaintReply(noResponse, [{ type: 'created', occurredAt: '2026-10-31T01:00:00.000Z' }, sent])).toBeNull()
    expect(staleComplaintReply(noResponse, [sent, { type: 'sent_date_corrected', occurredAt: TODAY }])).toBeNull()
  })

  it('is the latest reply from the organisation, for a complaint that says none came', () => {
    for (const type of ['acknowledged', 'action_required', 'refused']) {
      const reply = { type, occurredAt: '2026-12-02' }
      expect(staleComplaintReply(noResponse, [sent, reply]), type).toEqual(reply)
    }
    expect(
      staleComplaintReply(noResponse, [
        sent,
        { type: 'acknowledged', occurredAt: '2026-12-02' },
        { type: 'action_required', occurredAt: '2026-12-03' },
        { type: 'action_done', occurredAt: '2026-12-04' },
      ])
    ).toEqual({ type: 'action_required', occurredAt: '2026-12-03' })
  })

  it('is nothing for a complaint that answers the latest reply', () => {
    const answersOne = { basis: 'unsatisfactory', repliesAnswered: 1 } as const
    expect(staleComplaintReply(answersOne, [sent, { type: 'refused', occurredAt: '2026-11-25' }])).toBeNull()
    // What the person did themselves is not a reply from the organisation.
    expect(
      staleComplaintReply(answersOne, [
        sent,
        { type: 'action_required', occurredAt: '2026-11-25' },
        { type: 'action_done', occurredAt: '2026-11-26' },
      ])
    ).toBeNull()
  })

  it('is the later reply, for a complaint that answers an earlier one', () => {
    const later = { type: 'refused', occurredAt: '2026-12-02' }
    expect(
      staleComplaintReply({ basis: 'unsatisfactory', repliesAnswered: 1 }, [
        sent,
        { type: 'acknowledged', occurredAt: '2026-11-03' },
        later,
      ])
    ).toEqual(later)
  })

  it('cannot tell for a complaint written before the replies it answers were counted', () => {
    expect(
      staleComplaintReply({ basis: 'unsatisfactory' }, [
        sent,
        { type: 'acknowledged', occurredAt: '2026-11-03' },
        { type: 'refused', occurredAt: '2026-12-02' },
      ])
    ).toBeNull()
  })
})

describe('complaintRecipient', () => {
  const fixtureForm = () => sentRequest({ brokerSlug: FIXTURE_BROKER.slug, channel: 'web_form' })
  const entry = () => getRegistry().brokers.find((broker) => broker.slug === FIXTURE_BROKER.slug)!

  it('is where the request went, for a letter', async () => {
    const post = await stored(await sentRequest({ channel: 'post' }))
    expect(complaintRecipient(post, getBroker(EQUIFAX))).toEqual({
      channel: 'post',
      recipient: post.letter.recipient,
    })
    expect(post.letter.recipient.postalAddress).toBeTruthy()

  })

  it('is still where the request went when the entry\'s address has changed since: the complaint\'s page says so', async () => {
    const email = await stored(await sentRequest({ brokerSlug: FIXTURE_BROKER.slug, channel: 'email' }))
    entry().channels = [{ type: 'email', address: 'requests@example.test' }]
    expect(complaintRecipient(email, getBroker(FIXTURE_BROKER.slug))).toEqual({
      channel: 'email',
      recipient: { name: FIXTURE_BROKER.legalName, email: FIXTURE_BROKER.email },
    })
  })

  it('is nothing for a letter whose broker has left the registry, is no longer verified, or no longer gives that channel', async () => {
    const email = await stored(await sentRequest({ brokerSlug: FIXTURE_BROKER.slug, channel: 'email' }))
    expect(complaintRecipient(email, null)).toBeNull()

    entry().channels = entry().channels.filter((channel) => channel.type !== 'email')
    expect(complaintRecipient(email, getBroker(FIXTURE_BROKER.slug))).toBeNull()
    expect(await prepareComplaint(vault, email.id, {}, clock)).toEqual({ ok: false, reason: 'recipient_unavailable' })
    expect((await stored(email.id)).letter.complaint).toBeUndefined()

    fixture.cleanup()
    fixture = useFixtureRegistry()
    entry().verification = { status: 'unverified', origin: 'A test' }
    expect(complaintRecipient(email, getBroker(FIXTURE_BROKER.slug))).toBeNull()
  })

  it('is the entry\'s email address for a request that went through a web form', async () => {
    const request = await stored(await fixtureForm())
    expect(complaintRecipient(request, getBroker(FIXTURE_BROKER.slug))).toEqual({
      channel: 'email',
      recipient: { name: FIXTURE_BROKER.legalName, email: FIXTURE_BROKER.email },
    })
  })

  it('is the entry\'s postal address when it has no email address', async () => {
    const request = await stored(await fixtureForm())
    entry().channels = entry().channels.filter((channel) => channel.type !== 'email')
    expect(complaintRecipient(request, getBroker(FIXTURE_BROKER.slug))).toEqual({
      channel: 'post',
      recipient: { name: FIXTURE_BROKER.legalName, postalAddress: FIXTURE_BROKER.postalAddress },
    })
  })

  it('is nothing when the entry has neither, is no longer verified, or is gone', async () => {
    const request = await stored(await fixtureForm())
    entry().channels = entry().channels.filter((channel) => channel.type === 'web_form')
    expect(complaintRecipient(request, getBroker(FIXTURE_BROKER.slug))).toBeNull()
    expect(complaintRecipient(request, null)).toBeNull()

    entry().verification = { status: 'unverified', origin: 'A test' }
    expect(complaintRecipient(request, getBroker(FIXTURE_BROKER.slug))).toBeNull()
  })

  it('makes no letter when there is no address for one', async () => {
    // Experian's entry gives a web form and nothing else.
    const id = await sentRequest({ brokerSlug: 'experian-au', channel: 'web_form' })
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: false, reason: 'no_address' })
    expect((await stored(id)).letter.complaint).toBeUndefined()
  })

  it('writes a web-form request\'s complaint as a letter by email, with what the form was given', async () => {
    const id = await sentRequest({
      brokerSlug: FIXTURE_BROKER.slug,
      channel: 'web_form',
      identifierIds: [details.addresses[0].id],
    })
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: true })
    const complaint = (await stored(id)).letter.complaint!
    expect(complaint).toMatchObject({
      channel: 'email',
      recipient: { name: FIXTURE_BROKER.legalName, email: FIXTURE_BROKER.email },
    })
    expect(complaint.body).toContain(`Privacy Officer\n${FIXTURE_BROKER.legalName}\n\nDear Privacy Officer,`)
    expect(complaint.body).toContain(`Address: ${ADDRESS}`)
  })
})

describe('saveComplaintDraft and discardComplaint', () => {
  it('replaces the subject and body of the draft and keeps what the template wrote', async () => {
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, clock)
    const written = (await stored(id)).letter.complaint!.templateBody

    const saved = await saveComplaintDraft(vault, id, { subject: 'Mine', body: 'My own complaint.' })
    expect(saved).toEqual({ ok: true, version: (await stored(id)).updatedAt })
    expect((await stored(id)).letter.complaint).toMatchObject({
      subject: 'Mine',
      body: 'My own complaint.',
      templateBody: written,
    })
  })

  it('refuses a page that read the request before it was changed elsewhere, and writes nothing', async () => {
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, clock)
    const asTabTwoReadIt = await stored(id)
    // In another tab the complaint is saved with other words.
    await saveComplaintDraft(vault, id, { subject: 'Theirs', body: 'Their complaint.' }, asTabTwoReadIt.updatedAt)
    const theirs = await stored(id)

    expect(
      await saveComplaintDraft(vault, id, { subject: 'Mine', body: 'My older complaint.' }, asTabTwoReadIt.updatedAt)
    ).toEqual({ ok: false, reason: 'changed_elsewhere' })
    expect(
      await markComplaintSent(
        vault,
        id,
        { sentDate: TODAY, subject: 'Mine', body: 'My older complaint.', version: asTabTwoReadIt.updatedAt },
        clock
      )
    ).toEqual({ ok: false, reason: 'changed_elsewhere' })
    expect(await stored(id)).toEqual(theirs)
    expect((await listRequestEvents(vault, id)).map((event) => event.type)).toEqual(['created', 'sent'])

    expect(
      await markComplaintSent(vault, id, { sentDate: TODAY, subject: 'Theirs', body: 'Their complaint.', version: theirs.updatedAt }, clock)
    ).toEqual({ ok: true })
  })

  it('has nothing to change without a complaint, or once it has been sent', async () => {
    const id = await sentRequest()
    expect(await saveComplaintDraft(vault, id, { subject: 'Mine', body: 'Mine' })).toEqual({ ok: false, reason: 'not_draft' })
    expect(await saveComplaintDraft(vault, 'missing', { subject: 'Mine', body: 'Mine' })).toEqual({ ok: false, reason: 'not_found' })
    expect(await discardComplaint(vault, id)).toBe(false)

    await prepareComplaint(vault, id, {}, clock)
    await markComplaintSent(vault, id, { sentDate: TODAY }, clock)
    expect(await saveComplaintDraft(vault, id, { subject: 'Mine', body: 'Mine' })).toEqual({ ok: false, reason: 'not_draft' })
    expect(await discardComplaint(vault, id)).toBe(false)
    expect((await stored(id)).letter.complaint?.subject).toContain('Privacy complaint')
  })

  it('throws the draft away, so another can be prepared', async () => {
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, clock)
    expect(await discardComplaint(vault, id)).toBe(true)
    expect((await stored(id)).letter.complaint).toBeUndefined()
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: true })
  })
})

describe('markComplaintSent', () => {
  async function drafted(): Promise<string> {
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, clock)
    return id
  }

  it('sets the complaint\'s own due date 30 days on, adds the event and leaves the state alone', async () => {
    const id = await drafted()
    expect(await markComplaintSent(vault, id, { sentDate: TODAY }, clock)).toEqual({ ok: true })

    expect(await stored(id)).toMatchObject({
      status: 'sent',
      sentAt: SENT,
      dueAt: '2026-11-30',
      complaintSentAt: TODAY,
      complaintDueAt: '2026-12-31',
    })
    expect((await listRequestEvents(vault, id)).map((event) => [event.type, event.occurredAt])).toEqual([
      ['created', expect.any(String)],
      ['sent', SENT],
      ['complaint_sent', TODAY],
    ])
  })

  it('leaves a refused request refused', async () => {
    const id = await sentRequest({}, '2026-11-20')
    await recordReply(vault, id, { kind: 'refused', date: '2026-11-25' }, clock)
    await prepareComplaint(vault, id, { reason: REASON }, clock)
    expect(await markComplaintSent(vault, id, { sentDate: '2026-11-28' }, clock)).toEqual({ ok: true })
    expect(await stored(id)).toMatchObject({
      status: 'refused',
      complaintSentAt: '2026-11-28',
      complaintDueAt: '2026-12-28',
    })
  })

  it('stores the wording as it was sent, and refuses an empty one', async () => {
    const id = await drafted()
    for (const body of ['', '  \n ', '\u200B', '\uFEFF', '\u00A0', ' \u200B\n\uFEFF\u00A0\u2060\u200D ']) {
      expect(await markComplaintSent(vault, id, { sentDate: TODAY, subject: 'Mine', body }, clock)).toEqual({
        ok: false,
        reason: 'empty_body',
      })
    }
    expect(await markComplaintSent(vault, id, { sentDate: TODAY, subject: 'Mine', body: 'My own complaint.' }, clock)).toEqual({
      ok: true,
    })
    expect((await stored(id)).letter.complaint).toMatchObject({ subject: 'Mine', body: 'My own complaint.' })
  })

  it('refuses a date in the future, before the request was sent, or that is not a date', async () => {
    const id = await drafted()
    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-03' }, clock)).toEqual({ ok: false, reason: 'future_date' })
    expect(await markComplaintSent(vault, id, { sentDate: '2026-10-30' }, clock)).toEqual({
      ok: false,
      reason: 'before_overdue',
      earliest: '2026-12-01',
    })
    expect(await markComplaintSent(vault, id, { sentDate: '' }, clock)).toEqual({ ok: false, reason: 'invalid_date' })
    expect((await stored(id)).complaintSentAt).toBeNull()
  })

  it('refuses a "no response" complaint dated before the request was overdue: the request\'s own day, or its due date', async () => {
    // Sent on 31 October, answer due on 30 November, overdue from 1 December.
    const id = await drafted()
    for (const sentDate of [SENT, '2026-11-15', '2026-11-30']) {
      expect(await markComplaintSent(vault, id, { sentDate }, clock), sentDate).toEqual({
        ok: false,
        reason: 'before_overdue',
        earliest: '2026-12-01',
      })
    }
    expect(await stored(id)).toMatchObject({ complaintSentAt: null, complaintDueAt: null })
    expect((await listRequestEvents(vault, id)).map((event) => event.type)).toEqual(['created', 'sent'])

    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-01' }, clock)).toEqual({ ok: true })
  })

  it('holds a complaint about an acknowledged request that went overdue to the first overdue day too', async () => {
    const id = await sentRequest()
    await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-03' }, clock)
    await prepareComplaint(vault, id, { reason: REASON }, clock)

    // After the acknowledgement, but while the organisation still had time to act.
    expect(await markComplaintSent(vault, id, { sentDate: '2026-11-04' }, clock)).toEqual({
      ok: false,
      reason: 'before_overdue',
      earliest: '2026-12-01',
    })
    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-01' }, clock)).toEqual({ ok: true })
  })

  it('refuses a complaint about a refusal dated before that refusal, and accepts the day of the refusal', async () => {
    const id = await sentRequest({}, '2026-11-20')
    await recordReply(vault, id, { kind: 'refused', date: '2026-11-25' }, clock)
    await prepareComplaint(vault, id, { reason: REASON }, clock)

    for (const sentDate of ['2026-11-20', '2026-11-24']) {
      expect(await markComplaintSent(vault, id, { sentDate }, clock), sentDate).toEqual({
        ok: false,
        reason: 'before_refusal',
        earliest: '2026-11-25',
      })
    }
    expect((await stored(id)).complaintSentAt).toBeNull()
    expect(await markComplaintSent(vault, id, { sentDate: '2026-11-25' }, clock)).toEqual({ ok: true })
  })

  it('refuses a date before the latest thing recorded on the request', async () => {
    // Overdue since 1 December; acknowledged late, on 3 December; today is 5 December.
    const later = { today: '2026-12-05', serverToday: '2026-12-05' }
    const id = await sentRequest()
    await recordReply(vault, id, { kind: 'acknowledged', date: '2026-12-03' }, later)
    await prepareComplaint(vault, id, { reason: REASON }, later)

    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-02' }, later)).toEqual({
      ok: false,
      reason: 'before_latest',
      earliest: '2026-12-03',
    })
    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-03' }, later)).toEqual({ ok: true })
  })

  it('refuses a "no response" complaint once a reply has been recorded, whichever reply it is', async () => {
    const later = { today: '2026-12-03', serverToday: '2026-12-03' }
    const cases: [Partial<PrepareInput>, string][] = [
      [{}, 'acknowledged'],
      [{ kind: 'access' }, 'action_required'],
      [{ brokerSlug: 'quantium-au' }, 'refused'],
    ]
    for (const [which, reply] of cases) {
      const id = await sentRequest(which)
      await prepareComplaint(vault, id, {}, clock)
      expect((await stored(id)).letter.complaint?.body).toContain('I have not received a response.')

      // They answer the next day, before the complaint has gone.
      expect((await recordReply(vault, id, { kind: reply, date: '2026-12-02' }, later)).ok, reply).toBe(true)

      const before = await stored(id)
      expect(await markComplaintSent(vault, id, { sentDate: '2026-12-03' }, later), reply).toEqual({
        ok: false,
        reason: 'stale',
      })
      // With the wording on screen too: the check is on the server, whatever the page sends.
      expect(
        await markComplaintSent(vault, id, { sentDate: '2026-12-03', subject: 'Mine', body: 'Still no word.' }, later),
        reply
      ).toEqual({ ok: false, reason: 'stale' })
      expect(await stored(id), reply).toEqual(before)
      expect((await listRequestEvents(vault, id)).map((event) => event.type), reply).toEqual(['created', 'sent', reply])
    }
  })

  it('can be discarded and written again once it is out of date: the new one answers the reply', async () => {
    const later = { today: '2026-12-03', serverToday: '2026-12-03' }
    const id = await sentRequest()
    await prepareComplaint(vault, id, {}, clock)
    await recordReply(vault, id, { kind: 'acknowledged', date: '2026-12-02' }, later)
    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-03' }, later)).toEqual({ ok: false, reason: 'stale' })

    expect(await discardComplaint(vault, id)).toBe(true)
    expect(await prepareComplaint(vault, id, {}, later)).toEqual({ ok: false, reason: 'reason_required' })
    expect(await prepareComplaint(vault, id, { reason: REASON }, later)).toEqual({ ok: true, created: true })

    const complaint = (await stored(id)).letter.complaint!
    expect(complaint.basis).toBe('unsatisfactory')
    expect(complaint.body).toContain(`You responded on 2 December 2026, but your response does not resolve my request: ${REASON}`)
    expect(complaint.body).not.toContain('I have not received a response')
    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-03' }, later)).toEqual({ ok: true })
  })

  it('refuses a complaint that answers a reply once a later reply is recorded: it names the earlier one', async () => {
    const later = { today: '2026-12-03', serverToday: '2026-12-03' }
    const id = await sentRequest()
    await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-03' }, clock)
    await prepareComplaint(vault, id, { reason: REASON }, clock)
    expect((await stored(id)).letter.complaint).toMatchObject({ basis: 'unsatisfactory', repliesAnswered: 1 })
    expect((await stored(id)).letter.complaint?.body).toContain('You responded on 3 November 2026')

    // Something the person did is not a reply: the complaint still stands.
    await recordReply(vault, id, { kind: 'action_required', date: '2026-12-02' }, later)
    const before = await stored(id)
    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-03' }, later)).toEqual({ ok: false, reason: 'stale' })
    expect(await stored(id)).toEqual(before)

    // Discarded and prepared again, it answers the later reply.
    expect(await discardComplaint(vault, id)).toBe(true)
    expect(await prepareComplaint(vault, id, { reason: REASON }, later)).toEqual({ ok: true, created: true })
    const complaint = (await stored(id)).letter.complaint!
    expect(complaint.repliesAnswered).toBe(2)
    expect(complaint.body).toContain('You responded on 2 December 2026')
    expect(await markComplaintSent(vault, id, { sentDate: '2026-12-03' }, later)).toEqual({ ok: true })
  })

  it('still sends a complaint that answers a reply when all that followed is the person\'s own "I\'ve dealt with that"', async () => {
    const id = await sentRequest()
    await recordReply(vault, id, { kind: 'action_required', date: '2026-11-03' }, clock)
    await prepareComplaint(vault, id, { reason: REASON }, clock)
    await recordReply(vault, id, { kind: 'action_done', date: '2026-11-04' }, clock)
    expect(await markComplaintSent(vault, id, { sentDate: TODAY }, clock)).toEqual({ ok: true })
  })

  it('happens once, and only for a complaint that exists', async () => {
    const id = await drafted()
    await markComplaintSent(vault, id, { sentDate: TODAY }, clock)
    expect(await markComplaintSent(vault, id, { sentDate: TODAY }, clock)).toEqual({ ok: false, reason: 'not_draft' })
    expect((await listRequestEvents(vault, id)).filter((event) => event.type === 'complaint_sent')).toHaveLength(1)

    const other = await sentRequest({ kind: 'access' })
    expect(await markComplaintSent(vault, other, { sentDate: TODAY }, clock)).toEqual({ ok: false, reason: 'not_draft' })
    expect(await markComplaintSent(vault, 'missing', { sentDate: TODAY }, clock)).toEqual({ ok: false, reason: 'not_found' })
  })

  it('is refused once the request is finished', async () => {
    const id = await drafted()
    await recordReply(vault, id, { kind: 'completed', date: TODAY }, clock)
    expect(await markComplaintSent(vault, id, { sentDate: TODAY }, clock)).toEqual({ ok: false, reason: 'not_allowed' })
  })
})

describe('what a complaint discloses', () => {
  const sentClock = { today: SENT, serverToday: SENT }

  /** A letter with the address and the phone, sent after the address line was taken out by hand. */
  async function sentWithoutAddress(): Promise<string> {
    const prepared = await prepareRequest(vault, {
      brokerSlug: EQUIFAX,
      kind: 'stop_marketing',
      channel: 'email',
      identifierIds: [details.addresses[0].id, details.phones[0].id],
      today: SENT,
    })
    if (!prepared.ok) throw new Error(prepared.reason)
    const draft = await stored(prepared.id)
    expect(draft.letter.body).toContain(`Address: ${ADDRESS}\n`)
    const body = draft.letter.body.replace(`Address: ${ADDRESS}\n`, '')
    expect(await markSent(vault, prepared.id, { sentDate: SENT, subject: draft.letter.subject, body }, sentClock)).toEqual({
      ok: true,
    })
    return prepared.id
  }

  it('carries no address when the person took the address out of the letter they sent', async () => {
    const id = await sentWithoutAddress()
    expect((await stored(id)).letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Phone'])

    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: true })
    const complaint = (await stored(id)).letter.complaint!
    expect(complaint.body).toContain(`Name: Zebediah Quartermaine\nEmail: ${PERSONA.email}\nPhone: +61 491 570 156\n\nI am writing to make`)
    expect(complaint.body).not.toMatch(/Address:|Banksia|Paddington/)
  })

  it('records, when the complaint is sent, the details still in its own text', async () => {
    const id = await sentWithoutAddress()
    await prepareComplaint(vault, id, {}, clock)
    const complaint = (await stored(id)).letter.complaint!
    // While it is a draft it has no record of its own: it shows what the request disclosed.
    expect(complaint.disclosed).toBeUndefined()

    const body = complaint.body.replace('Phone: +61 491 570 156\n', '')
    expect(await markComplaintSent(vault, id, { sentDate: TODAY, subject: complaint.subject, body }, clock)).toEqual({ ok: true })

    const sent = await stored(id)
    expect(sent.letter.complaint?.disclosed).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
    ])
    // The request's own record is what the request carried, and is not changed by the complaint.
    expect(sent.letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Phone'])
  })

  it('records the whole list for a complaint sent as it was written', async () => {
    const id = await sentRequest({ identifierIds: [details.addresses[0].id] })
    await prepareComplaint(vault, id, {}, clock)
    await markComplaintSent(vault, id, { sentDate: TODAY }, clock)
    const sent = await stored(id)
    expect(sent.letter.complaint?.disclosed).toEqual(sent.letter.disclosed)
    expect(sent.letter.complaint?.disclosed).toHaveLength(3)
  })

  it('writes the complaint for a letter sent in the person’s own words: the name and the contact email are on its record', async () => {
    const prepared = await prepareRequest(vault, { brokerSlug: EQUIFAX, kind: 'access', channel: 'email', today: SENT })
    if (!prepared.ok) throw new Error(prepared.reason)
    // Sent without the contact email anywhere in it, and with the name written another way.
    await saveDraft(vault, prepared.id, { subject: 'Access request', body: 'Please send me what you hold.\n\nZ. Quartermaine' })
    expect(await markSent(vault, prepared.id, { sentDate: SENT }, sentClock)).toEqual({ ok: true })
    // They identify the sender: the letter was this person's, sent from this mailbox.
    expect((await stored(prepared.id)).letter.disclosed).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
    ])

    expect(await prepareComplaint(vault, prepared.id, {}, clock)).toEqual({ ok: true, created: true })
    const complaint = (await stored(prepared.id)).letter.complaint!
    expect(complaint.body).toContain('Zebediah Quartermaine')
    expect(complaint.body).toContain(PERSONA.email)
  })

  it('writes the complaint for a record that an earlier version kept without the name or the contact email', async () => {
    const id = await sentRequest({ identifierIds: [details.phones[0].id] })
    const request = await stored(id)
    // As an earlier version could record a letter edited by hand: the phone number, and neither name nor contact email.
    const phoneOnly = request.letter.disclosed!.filter((detail) => detail.label === 'Phone')
    expect(phoneOnly).toHaveLength(1)
    expect(await changeRequest(vault, request, { letter: { ...request.letter, disclosed: phoneOnly } })).toBe(true)

    // The sender is given from the profile, before what the record holds; nothing else is added.
    expect(await complaintDetails(vault, await stored(id))).toEqual({
      fullName: 'Zebediah Quartermaine',
      contactEmail: PERSONA.email,
      details: [{ label: 'Name', value: 'Zebediah Quartermaine' }, { label: 'Email', value: PERSONA.email }, ...phoneOnly],
    })
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: true })
    const complaint = (await stored(id)).letter.complaint!
    expect(complaint.body).toContain('Name: Zebediah Quartermaine')
    expect(complaint.body).not.toContain('Banksia')
  })
})

describe('a complaint whose recipient the registry no longer gives', () => {
  const entry = () => getRegistry().brokers.find((broker) => broker.slug === FIXTURE_BROKER.slug)!
  const NEW_EMAIL = 'requests@example.test'
  const NEW_ADDRESS = 'Example Data Pty Ltd\nPO Box 7\nSydney NSW 2000'

  async function drafted(channel: 'email' | 'post' | 'web_form'): Promise<string> {
    const id = await sentRequest({ brokerSlug: FIXTURE_BROKER.slug, channel })
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: true })
    return id
  }
  const check = async (id: string) => checkComplaintRecipient(await stored(id), getBroker(FIXTURE_BROKER.slug))

  it('finds nothing to say while the complaint goes where the entry says', async () => {
    expect(await check(await drafted('email'))).toEqual({ state: 'current' })
    // Nothing to check without a complaint, or once it has gone.
    const none = await sentRequest({ brokerSlug: FIXTURE_BROKER.slug, channel: 'post', kind: 'access' })
    expect(await check(none)).toEqual({ state: 'current' })
  })

  it('gives both addresses when the entry has changed since the request was sent, and takes the new one when asked', async () => {
    const id = await sentRequest({ brokerSlug: FIXTURE_BROKER.slug, channel: 'email' })
    entry().channels = [{ type: 'email', address: NEW_EMAIL }]
    // Prepared after the change: it starts with the address the request went to, and says so.
    expect(await prepareComplaint(vault, id, {}, clock)).toEqual({ ok: true, created: true })
    expect(await check(id)).toEqual({
      state: 'changed',
      what: 'email address',
      stored: FIXTURE_BROKER.email,
      current: NEW_EMAIL,
    })
    // It can still be sent where the request went: the page shows both and the person decides.

    expect(await updateComplaintRecipient(vault, id)).toEqual({ ok: true, letterUpdated: true })
    const after = await stored(id)
    expect(after.letter.complaint?.recipient).toEqual({ name: FIXTURE_BROKER.legalName, email: NEW_EMAIL })
    // Where the request itself went is a record, and stays.
    expect(after.letter.recipient.email).toBe(FIXTURE_BROKER.email)
    expect(await check(id)).toEqual({ state: 'current' })
    expect(await updateComplaintRecipient(vault, id)).toEqual({ ok: false, reason: 'nothing_to_update' })
  })

  it('puts a new postal address at the top of the complaint too, unless the person has changed that part', async () => {
    const id = await drafted('post')
    entry().channels = [{ type: 'post', address: NEW_ADDRESS }]
    expect(await updateComplaintRecipient(vault, id)).toEqual({ ok: true, letterUpdated: true })
    const complaint = (await stored(id)).letter.complaint!
    expect(complaint.recipient.postalAddress).toBe(NEW_ADDRESS)
    expect(complaint.body).toContain(`Privacy Officer\n${FIXTURE_BROKER.legalName}\nPO Box 7\nSydney NSW 2000\n\nDear`)
    expect(complaint.templateBody).toBe(complaint.body)
    expect(complaint.body).not.toContain('London')

    const other = await sentRequest({ brokerSlug: FIXTURE_BROKER.slug, channel: 'post', kind: 'access' })
    await prepareComplaint(vault, other, {}, clock)
    await saveComplaintDraft(vault, other, { subject: 'Mine', body: 'My own complaint, to your London office.' })
    entry().channels = [{ type: 'post', address: 'Example Data Pty Ltd\nPO Box 9\nPerth WA 6000' }]
    expect(await updateComplaintRecipient(vault, other)).toEqual({ ok: true, letterUpdated: false })
    expect((await stored(other)).letter.complaint?.body).toBe('My own complaint, to your London office.')
  })

  it('cannot be sent, or given another address, once the entry no longer gives its channel or is no longer verified', async () => {
    const id = await drafted('email')
    const before = await stored(id)
    entry().channels = entry().channels.filter((channel) => channel.type !== 'email')
    expect(await check(id)).toEqual({ state: 'unavailable', reason: 'channel_gone' })
    expect(await markComplaintSent(vault, id, { sentDate: TODAY }, clock)).toEqual({
      ok: false,
      reason: 'recipient_unavailable',
    })
    expect(await updateComplaintRecipient(vault, id)).toEqual({ ok: false, reason: 'unavailable' })

    entry().verification = { status: 'unverified', origin: 'A test' }
    expect(await check(id)).toEqual({ state: 'unavailable', reason: 'unverified' })
    expect(await markComplaintSent(vault, id, { sentDate: TODAY }, clock)).toEqual({
      ok: false,
      reason: 'recipient_unavailable',
    })
    expect(await stored(id)).toEqual(before)
    // It can still be thrown away.
    expect(await discardComplaint(vault, id)).toBe(true)
  })

  it('checks the complaint of a web-form request against the entry\'s letter addresses the same way', async () => {
    const id = await drafted('web_form')
    expect(await check(id)).toEqual({ state: 'current' })
    entry().channels = [{ type: 'email', address: NEW_EMAIL }, ...entry().channels.filter((channel) => channel.type !== 'email')]
    expect(await check(id)).toMatchObject({ state: 'changed', stored: FIXTURE_BROKER.email, current: NEW_EMAIL })
  })
})
