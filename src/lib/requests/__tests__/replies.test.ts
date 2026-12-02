import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MINIMAL_PROFILE, containsText, createTestVault, vault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { changeRequest, getRequest } from '@/lib/db/repositories/requests'
import { markSent, prepareRequest } from '../prepare'
import { NOTE_MAX_LENGTH, correctSentDate, recordReply } from '../replies'

let test: TestVault

const TODAY = '2026-12-01'
const SENT = '2026-11-10'
const clock = { today: TODAY, serverToday: TODAY }

beforeEach(async () => {
  test = await createTestVault()
  await createProfile(vault, MINIMAL_PROFILE)
})

afterEach(() => {
  test.cleanup()
})

async function draft(kind = 'stop_marketing'): Promise<string> {
  const result = await prepareRequest(vault, { brokerSlug: 'equifax-marketing-au', kind, channel: 'email', today: TODAY })
  if (!result.ok) throw new Error(result.reason)
  return result.id
}

async function sent(kind?: string): Promise<string> {
  const id = await draft(kind)
  expect(await markSent(vault, id, { sentDate: SENT }, clock)).toEqual({ ok: true })
  return id
}

const status = async (id: string) => (await getRequest(vault, id))?.status
const timeline = async (id: string) =>
  (await listRequestEvents(vault, id)).map((event) => [event.type, event.occurredAt, event.note])

describe('recordReply', () => {
  it('records an acknowledgement with its date and note, and moves the request on', async () => {
    const id = await sent()
    expect(
      await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-12', note: ' They wrote back to Zebediah. \r\n' }, clock)
    ).toEqual({ ok: true, status: 'acknowledged' })

    expect(await status(id)).toBe('acknowledged')
    expect(await timeline(id)).toEqual([
      ['created', expect.any(String), undefined],
      ['sent', SENT, undefined],
      ['acknowledged', '2026-11-12', 'They wrote back to Zebediah.'],
    ])
  })

  it('keeps the note out of the database file', async () => {
    const id = await sent()
    await recordReply(vault, id, { kind: 'refused', date: SENT, note: 'They said the wombat clause applies.' }, clock)
    expect(containsText(test.fileBytes(), 'wombat')).toBe(false)
  })

  it('records no note when none is given', async () => {
    const id = await sent()
    await recordReply(vault, id, { kind: 'acknowledged', date: SENT, note: '  \n ' }, clock)
    await recordReply(vault, id, { kind: 'action_required', date: SENT }, clock)
    expect((await timeline(id)).slice(2)).toEqual([
      ['acknowledged', SENT, undefined],
      ['action_required', SENT, undefined],
    ])
  })

  it('goes from "they asked me for something" back to acknowledged, then to done', async () => {
    const id = await sent()
    expect(await recordReply(vault, id, { kind: 'action_required', date: '2026-11-15' }, clock)).toEqual({
      ok: true,
      status: 'action_required',
    })
    expect(await recordReply(vault, id, { kind: 'action_done', date: '2026-11-16' }, clock)).toEqual({
      ok: true,
      status: 'acknowledged',
    })
    expect(await recordReply(vault, id, { kind: 'completed', date: '2026-11-20' }, clock)).toEqual({
      ok: true,
      status: 'completed',
    })
    expect((await timeline(id)).map(([type]) => type)).toEqual([
      'created',
      'sent',
      'action_required',
      'action_done',
      'completed',
    ])
  })

  it('records a refusal, and then only lets the request be closed', async () => {
    const id = await sent()
    await recordReply(vault, id, { kind: 'refused', date: '2026-11-20' }, clock)
    expect(await status(id)).toBe('refused')
    for (const kind of ['acknowledged', 'action_required', 'action_done', 'completed', 'refused']) {
      expect(await recordReply(vault, id, { kind, date: '2026-11-21' }, clock), kind).toEqual({
        ok: false,
        reason: 'not_allowed',
      })
    }
    expect(await recordReply(vault, id, { kind: 'closed', date: '2026-11-21' }, clock)).toEqual({
      ok: true,
      status: 'closed',
    })
  })

  it('takes no reply on a draft', async () => {
    const id = await draft()
    for (const kind of ['acknowledged', 'action_required', 'completed', 'refused', 'closed']) {
      expect(await recordReply(vault, id, { kind, date: TODAY }, clock), kind).toEqual({ ok: false, reason: 'draft' })
    }
    expect(await status(id)).toBe('draft')
    expect(await timeline(id)).toHaveLength(1)
  })

  it('lets nothing leave closed or completed', async () => {
    const closed = await sent()
    await recordReply(vault, closed, { kind: 'closed', date: TODAY }, clock)
    const completed = await sent('access')
    await recordReply(vault, completed, { kind: 'completed', date: TODAY }, clock)

    for (const id of [closed, completed]) {
      for (const kind of ['acknowledged', 'action_required', 'action_done', 'completed', 'refused', 'closed']) {
        expect(await recordReply(vault, id, { kind, date: TODAY }, clock), kind).toEqual({
          ok: false,
          reason: 'not_allowed',
        })
      }
    }
    expect(await status(closed)).toBe('closed')
    expect(await status(completed)).toBe('completed')
  })

  it('refuses a date before the request was sent, a date in the future, and one that is not a date', async () => {
    const id = await sent()
    expect(await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-09' }, clock)).toEqual({
      ok: false,
      reason: 'before_sent',
    })
    expect(await recordReply(vault, id, { kind: 'acknowledged', date: '2026-12-03' }, clock)).toEqual({
      ok: false,
      reason: 'future_date',
    })
    for (const date of ['', '12/11/2026', '2026-02-30']) {
      expect(await recordReply(vault, id, { kind: 'acknowledged', date }, clock), date).toEqual({
        ok: false,
        reason: 'invalid_date',
      })
    }
    expect(await status(id)).toBe('sent')
    expect(await timeline(id)).toHaveLength(2)
  })

  it('refuses a date before the latest thing already recorded, and says which day that is', async () => {
    const id = await sent()
    await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-15' }, clock)

    // After the request was sent, but before the acknowledgement.
    expect(await recordReply(vault, id, { kind: 'refused', date: '2026-11-14' }, clock)).toEqual({
      ok: false,
      reason: 'before_latest',
      earliest: '2026-11-15',
    })
    expect(await recordReply(vault, id, { kind: 'action_required', date: '2026-11-12' }, clock)).toEqual({
      ok: false,
      reason: 'before_latest',
      earliest: '2026-11-15',
    })
    expect(await status(id)).toBe('acknowledged')
    expect(await timeline(id)).toHaveLength(3)

    // The same day is allowed, and so is any later one.
    expect((await recordReply(vault, id, { kind: 'action_required', date: '2026-11-15' }, clock)).ok).toBe(true)
    expect(await recordReply(vault, id, { kind: 'action_done', date: '2026-11-14' }, clock)).toMatchObject({
      reason: 'before_latest',
      earliest: '2026-11-15',
    })
    expect((await recordReply(vault, id, { kind: 'action_done', date: '2026-11-20' }, clock)).ok).toBe(true)
    // Closing is dated too.
    expect(await recordReply(vault, id, { kind: 'closed', date: '2026-11-19' }, clock)).toEqual({
      ok: false,
      reason: 'before_latest',
      earliest: '2026-11-20',
    })
    expect((await recordReply(vault, id, { kind: 'closed', date: '2026-11-20' }, clock)).ok).toBe(true)
  })

  it('holds a date to the corrected sent date, not to the day the correction was made', async () => {
    const id = await sent()
    // Corrected today (1 December) to 5 November: the correction is not something that happened to the request.
    expect(await correctSentDate(vault, id, { sentDate: '2026-11-05' }, clock)).toEqual({ ok: true })
    expect(await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-04' }, clock)).toEqual({
      ok: false,
      reason: 'before_sent',
    })
    expect((await recordReply(vault, id, { kind: 'acknowledged', date: '2026-11-06' }, clock)).ok).toBe(true)
  })

  it('accepts the day it was sent, and one day past the server\'s date for someone ahead of it', async () => {
    const id = await sent()
    expect((await recordReply(vault, id, { kind: 'acknowledged', date: SENT }, clock)).ok).toBe(true)
    const ahead = { today: '2026-12-02', serverToday: TODAY }
    expect((await recordReply(vault, id, { kind: 'action_required', date: '2026-12-02' }, ahead)).ok).toBe(true)
  })

  it('takes a note of up to 2,000 characters and no more', async () => {
    const id = await sent()
    expect(NOTE_MAX_LENGTH).toBe(2000)
    expect(await recordReply(vault, id, { kind: 'acknowledged', date: SENT, note: 'x'.repeat(2001) }, clock)).toEqual({
      ok: false,
      reason: 'note_too_long',
    })
    expect(await status(id)).toBe('sent')
    expect((await recordReply(vault, id, { kind: 'acknowledged', date: SENT, note: 'x'.repeat(2000) }, clock)).ok).toBe(true)
  })

  it('does not know a reply that is not one, or a request that is not there', async () => {
    const id = await sent()
    for (const kind of ['escalated', 'complaint_sent', 'sent', 'draft', '']) {
      expect(await recordReply(vault, id, { kind, date: TODAY }, clock), kind).toEqual({ ok: false, reason: 'not_allowed' })
    }
    expect(await recordReply(vault, 'missing', { kind: 'acknowledged', date: TODAY }, clock)).toEqual({
      ok: false,
      reason: 'not_found',
    })
  })

  it('lets a request that is with the regulator be completed or closed, and nothing else', async () => {
    const id = await sent()
    await changeRequest(vault, (await getRequest(vault, id))!, { status: 'escalated' })
    for (const kind of ['acknowledged', 'action_required', 'refused']) {
      expect((await recordReply(vault, id, { kind, date: TODAY }, clock)).ok, kind).toBe(false)
    }
    expect(await recordReply(vault, id, { kind: 'completed', date: TODAY }, clock)).toEqual({ ok: true, status: 'completed' })
  })
})

describe('correctSentDate', () => {
  it('changes the sent date and the due date and says so in the history', async () => {
    const id = await sent()
    expect(await correctSentDate(vault, id, { sentDate: '2026-11-05' }, clock)).toEqual({ ok: true })

    expect(await getRequest(vault, id)).toMatchObject({ status: 'sent', sentAt: '2026-11-05', dueAt: '2026-12-05' })
    const events = await listRequestEvents(vault, id)
    expect(events.map((event) => event.type)).toEqual(['created', 'sent', 'sent_date_corrected'])
    expect(events.at(-1)).toMatchObject({ occurredAt: TODAY, detail: { from: SENT, to: '2026-11-05' } })
  })

  it('can be done again while nothing else has happened', async () => {
    const id = await sent()
    await correctSentDate(vault, id, { sentDate: '2026-11-05' }, clock)
    expect(await correctSentDate(vault, id, { sentDate: '2026-11-07' }, clock)).toEqual({ ok: true })
    expect((await getRequest(vault, id))?.dueAt).toBe('2026-12-07')
  })

  it('applies the rules of the sent date', async () => {
    const id = await sent()
    expect(await correctSentDate(vault, id, { sentDate: '2026-12-03' }, clock)).toEqual({ ok: false, reason: 'future_date' })
    expect(await correctSentDate(vault, id, { sentDate: '2025-11-30' }, clock)).toEqual({ ok: false, reason: 'too_old' })
    expect(await correctSentDate(vault, id, { sentDate: 'yesterday' }, clock)).toEqual({ ok: false, reason: 'invalid_date' })
    expect(await correctSentDate(vault, id, { sentDate: SENT }, clock)).toEqual({ ok: false, reason: 'unchanged' })
    expect((await getRequest(vault, id))?.sentAt).toBe(SENT)
  })

  it('is refused once anything later has been recorded, and on a draft', async () => {
    const replied = await sent()
    await recordReply(vault, replied, { kind: 'acknowledged', date: SENT }, clock)
    expect(await correctSentDate(vault, replied, { sentDate: '2026-11-05' }, clock)).toEqual({
      ok: false,
      reason: 'not_allowed',
    })

    // A draft has no sent date to correct.
    const other = await draft('access')
    expect(await correctSentDate(vault, other, { sentDate: '2026-11-05' }, clock)).toEqual({ ok: false, reason: 'not_allowed' })
    expect(await correctSentDate(vault, 'missing', { sentDate: '2026-11-05' }, clock)).toEqual({ ok: false, reason: 'not_found' })
    expect((await getRequest(vault, replied))?.sentAt).toBe(SENT)
  })

  it('is refused while a complaint has been prepared: it quotes the sent date', async () => {
    const id = await sent()
    const request = (await getRequest(vault, id))!
    await changeRequest(vault, request, {
      letter: {
        ...request.letter,
        complaint: {
          templateId: 'au-complaint',
          templateVersion: 1,
          channel: 'email',
          recipient: request.letter.recipient,
          subject: 'A complaint',
          body: 'A complaint',
          templateBody: 'A complaint',
          basis: 'no_response',
          responseDays: 30,
        },
      },
    })
    expect(await correctSentDate(vault, id, { sentDate: '2026-11-05' }, clock)).toEqual({ ok: false, reason: 'has_complaint' })
  })
})
