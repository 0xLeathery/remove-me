import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/lib/db'
import { listBrokers } from '@/lib/registry'
import { createProfile } from '../profiles'
import { appendRequestEvent, listRequestEvents } from '../request-events'
import {
  changeRequest,
  createDraftOnce,
  discardDraft,
  findOpenDraft,
  getRequest,
  getRequestSummary,
  listEveryoneSummaries,
  listRequestSummaries,
  markRequestSent,
  refTokenExists,
  saveDraftLetter,
  type NewRequest,
  type RequestRecord,
} from '../requests'
import { SealedValueError } from '@/lib/vault/core'
import { MINIMAL_PROFILE, SECOND_PROFILE, actingAs, PERSONA, containsText, createTestVault, vault, type TestVault } from './helpers'

let test: TestVault
let profileId: string

const LETTER = {
  recipient: {
    name: 'Equifax Australia Marketing Services Pty Limited',
    postalAddress: 'GPO Box 13294\nBRISBANE QLD 4001',
  },
  subject: 'Request under Australian Privacy Principle 7 (ref RM-7F3K2Q)',
  body: 'Name: Zebediah Quartermaine\nEmail: zeb.quartermaine@example.test',
  identifierIds: ['identifier-1'],
  responseDays: 30,
}

function newRequest(overrides: Partial<NewRequest> = {}): NewRequest {
  return {
    brokerSlug: 'equifax-marketing-au',
    kind: 'stop_marketing',
    legalBasis: 'APP 7',
    channel: 'post',
    refToken: 'RM-7F3K2Q',
    templateId: 'au-app7',
    templateVersion: 1,
    letter: LETTER,
    ...overrides,
  }
}

/** Stores a new draft the way the app does, and reads it back. */
async function createRequest(unlocked: typeof vault, input: NewRequest): Promise<RequestRecord> {
  const { id, created } = await createDraftOnce(unlocked, input)
  if (!created) throw new Error('An open draft for this broker and kind already existed')
  const stored = await getRequest(unlocked, id)
  if (!stored) throw new Error('The draft was not stored')
  return stored
}

beforeEach(async () => {
  test = await createTestVault()
  listBrokers() // puts the registry brokers in the table
  profileId = (await createProfile(vault, MINIMAL_PROFILE)).id
})

afterEach(() => {
  test.cleanup()
})

describe('a new draft', () => {
  it('stores a draft and reads it back with its letter', async () => {
    const created = await createRequest(vault, newRequest())
    expect(created.status).toBe('draft')
    expect(created.sentAt).toBeNull()
    expect(created.dueAt).toBeNull()

    const found = await getRequest(vault, created.id)
    expect(found).toMatchObject({
      id: created.id,
      profileId,
      brokerSlug: 'equifax-marketing-au',
      kind: 'stop_marketing',
      legalBasis: 'APP 7',
      channel: 'post',
      status: 'draft',
      refToken: 'RM-7F3K2Q',
      templateId: 'au-app7',
      templateVersion: 1,
      letter: LETTER,
    })
  })

  it('records a "created" event', async () => {
    const created = await createRequest(vault, newRequest())
    const events = await listRequestEvents(vault, created.id)
    expect(events.map((event) => event.type)).toEqual(['created'])
  })

  it('refuses a reference code that is already used', async () => {
    await createRequest(vault, newRequest())
    expect(refTokenExists('RM-7F3K2Q')).toBe(true)
    expect(refTokenExists('RM-AAAAAA')).toBe(false)
    // Another kind, so it is not the open draft given back: only the code clashes.
    await expect(createDraftOnce(vault, newRequest({ kind: 'access' }))).rejects.toThrow(/UNIQUE/i)
    expect(listRequestSummaries(vault)).toHaveLength(1)
  })

  it('refuses a broker that is not in the table', async () => {
    await expect(createDraftOnce(vault, newRequest({ brokerSlug: 'nobody' }))).rejects.toThrow(/FOREIGN KEY/i)
  })

  it('returns null for an unknown ID', async () => {
    expect(await getRequest(vault, 'missing')).toBeNull()
  })
})

describe('createDraftOnce', () => {
  it('creates the draft the first time and gives the same one back after that', async () => {
    const first = await createDraftOnce(vault, newRequest())
    expect(first.created).toBe(true)
    expect(findOpenDraft(vault, 'equifax-marketing-au', 'stop_marketing')).toBe(first.id)

    const again = await createDraftOnce(vault, newRequest({ refToken: 'RM-222222' }))
    expect(again).toEqual({ id: first.id, created: false })
    expect(listRequestSummaries(vault)).toHaveLength(1)
    expect(refTokenExists('RM-222222')).toBe(false)
  })

  it('keeps one draft when two are prepared at the same moment', async () => {
    const [a, b] = await Promise.all([
      createDraftOnce(vault, newRequest()),
      createDraftOnce(vault, newRequest({ refToken: 'RM-222222' })),
    ])
    expect(a.id).toBe(b.id)
    expect([a.created, b.created].sort()).toEqual([false, true])
    expect(listRequestSummaries(vault)).toHaveLength(1)
  })

  it('makes a separate draft for another kind or another broker', async () => {
    const first = await createDraftOnce(vault, newRequest())
    const access = await createDraftOnce(vault, newRequest({ kind: 'access', refToken: 'RM-222222' }))
    const other = await createDraftOnce(vault, newRequest({ brokerSlug: 'experian-au', refToken: 'RM-333333' }))
    expect(new Set([first.id, access.id, other.id]).size).toBe(3)
    expect([access.created, other.created]).toEqual([true, true])
  })

  it('makes a new draft once the earlier one has been sent', async () => {
    const first = await createDraftOnce(vault, newRequest())
    await markRequestSent(vault, (await getRequest(vault, first.id))!, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    expect(findOpenDraft(vault, 'equifax-marketing-au', 'stop_marketing')).toBeNull()

    const second = await createDraftOnce(vault, newRequest({ refToken: 'RM-222222' }))
    expect(second.created).toBe(true)
    expect(second.id).not.toBe(first.id)
  })
})

describe('discardDraft', () => {
  it('removes a draft and its history', async () => {
    const created = await createRequest(vault, newRequest())
    await appendRequestEvent(vault, { requestId: created.id, type: 'note', occurredAt: '2026-12-02', note: 'A note' })
    expect(getDb().all('SELECT id FROM request_events')).toHaveLength(2)

    expect(discardDraft(vault, created.id)).toBe(true)

    expect(await getRequest(vault, created.id)).toBeNull()
    expect(getDb().all('SELECT id FROM requests')).toHaveLength(0)
    expect(getDb().all('SELECT id FROM request_events')).toHaveLength(0)
    expect(refTokenExists('RM-7F3K2Q')).toBe(false)
  })

  it('leaves other requests and their history alone', async () => {
    const keep = await createRequest(vault, newRequest())
    const drop = await createRequest(vault, newRequest({ kind: 'access', refToken: 'RM-222222' }))
    expect(discardDraft(vault, drop.id)).toBe(true)
    expect((await getRequest(vault, keep.id))?.status).toBe('draft')
    expect(await listRequestEvents(vault, keep.id)).toHaveLength(1)
  })

  it('never removes a request that has been sent, or one that does not exist', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    expect(discardDraft(vault, created.id)).toBe(false)
    expect((await getRequest(vault, created.id))?.status).toBe('sent')
    expect(await listRequestEvents(vault, created.id)).toHaveLength(2)
    expect(discardDraft(vault, 'missing')).toBe(false)
  })
})

describe('saveDraftLetter', () => {
  it('replaces the subject and body of a draft and keeps the rest', async () => {
    const created = await createRequest(vault, newRequest())
    const version = await saveDraftLetter(vault, created, { subject: 'New subject', body: 'New body' })
    const found = await getRequest(vault, created.id)
    expect(found?.letter).toEqual({ ...LETTER, subject: 'New subject', body: 'New body' })
    // What it gives back is the row's new timestamp: the version the next write must carry.
    expect(version).toBe(found?.updatedAt)
    expect(version! > created.updatedAt).toBe(true)
  })

  it('writes nothing when the draft has changed since it was read: the older copy loses', async () => {
    const created = await createRequest(vault, newRequest())
    // Another tab saves first.
    expect(await saveDraftLetter(vault, created, { subject: 'Theirs', body: 'Their words' })).not.toBeNull()
    const theirs = await getRequest(vault, created.id)

    // `created` is now an older copy of the row.
    expect(await saveDraftLetter(vault, created, { subject: 'Mine', body: 'My older words' })).toBeNull()
    expect(await getRequest(vault, created.id)).toEqual(theirs)

    // Read again, and the save goes through.
    expect(await saveDraftLetter(vault, theirs!, { subject: 'Mine', body: 'My words' })).not.toBeNull()
    expect((await getRequest(vault, created.id))?.letter.body).toBe('My words')
  })

  it('has no letter to change on a web-form request', async () => {
    const created = await createRequest(
      vault,
      newRequest({ channel: 'web_form', letter: { ...LETTER, subject: '', body: '' } })
    )
    expect(await saveDraftLetter(vault, created, { subject: 'A letter', body: 'A letter' })).toBeNull()
    expect((await getRequest(vault, created.id))?.letter.body).toBe('')
  })

  it('does not change a request that has been sent', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    // With the copy read before it was sent, and with a fresh one.
    expect(await saveDraftLetter(vault, created, { subject: 'Late', body: 'Late' })).toBeNull()
    const sent = (await getRequest(vault, created.id))!
    expect(await saveDraftLetter(vault, sent, { subject: 'Late', body: 'Late' })).toBeNull()
    expect((await getRequest(vault, created.id))?.letter.subject).toBe(LETTER.subject)
  })
})

describe('markRequestSent', () => {
  it('moves a draft to sent with its dates and records the event', async () => {
    const created = await createRequest(vault, newRequest())
    expect(
      await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    ).toBe(true)

    expect(await getRequest(vault, created.id)).toMatchObject({
      status: 'sent',
      sentAt: '2026-12-01',
      dueAt: '2026-12-31',
      letter: LETTER,
    })
    const events = await listRequestEvents(vault, created.id)
    expect(events.map((event) => [event.type, event.occurredAt])).toEqual([
      ['created', expect.any(String)],
      ['sent', '2026-12-01'],
    ])
  })

  it('snapshots the wording that was sent', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, {
      sentAt: '2026-12-01',
      dueAt: '2026-12-31',
      subject: 'Edited subject',
      body: 'Edited body',
    })
    expect((await getRequest(vault, created.id))?.letter).toEqual({
      ...LETTER,
      subject: 'Edited subject',
      body: 'Edited body',
    })
  })

  it('happens once', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    expect(
      await markRequestSent(vault, created, { sentAt: '2026-12-05', dueAt: '2027-01-04' })
    ).toBe(false)
    const sent = (await getRequest(vault, created.id))!
    expect(await markRequestSent(vault, sent, { sentAt: '2026-12-05', dueAt: '2027-01-04' })).toBe(false)
    expect((await getRequest(vault, created.id))?.sentAt).toBe('2026-12-01')
    expect(await listRequestEvents(vault, created.id)).toHaveLength(2)
    expect(
      await markRequestSent(vault, { ...created, id: 'missing' }, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    ).toBe(false)
  })

  it('sends nothing from an older copy of a draft that has changed since: no state, no wording, no event', async () => {
    const created = await createRequest(vault, newRequest())
    // The letter is replaced in another tab (written again, or saved).
    await saveDraftLetter(vault, created, { subject: 'Newer subject', body: 'Newer body' })
    const newer = await getRequest(vault, created.id)

    expect(
      await markRequestSent(vault, created, {
        sentAt: '2026-12-01',
        dueAt: '2026-12-31',
        subject: 'Older subject',
        body: 'Older body',
      })
    ).toBe(false)
    expect(await getRequest(vault, created.id)).toEqual(newer)
    expect((await listRequestEvents(vault, created.id)).map((event) => event.type)).toEqual(['created'])
  })
})

describe('markRequestSent with what it disclosed', () => {
  it('seals the snapshot of the details with the request', async () => {
    const created = await createRequest(vault, newRequest())
    const disclosed = [
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
    ]
    await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31', disclosed })
    expect((await getRequest(vault, created.id))?.letter.disclosed).toEqual(disclosed)
  })

  it('keeps the list a letter was sealed with when none is given', async () => {
    const inLetter = [
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
    ]
    const base = newRequest()
    const created = await createRequest(vault, { ...base, letter: { ...base.letter, disclosed: inLetter } })
    await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31', body: 'My own words.' })
    expect((await getRequest(vault, created.id))?.letter).toMatchObject({ body: 'My own words.', disclosed: inLetter })
  })

  it('leaves a request sent without one as it was', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    expect((await getRequest(vault, created.id))?.letter).not.toHaveProperty('disclosed')
  })
})

describe('changeRequest', () => {
  async function sent() {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, { sentAt: '2026-10-01', dueAt: '2026-10-31' })
    return (await getRequest(vault, created.id))!
  }

  it('changes the state and adds the event, with its note sealed', async () => {
    const request = await sent()
    expect(
      await changeRequest(vault, request, {
        status: 'acknowledged',
        event: { type: 'acknowledged', occurredAt: '2026-10-05', note: 'Zebediah got an auto-reply' },
      })
    ).toBe(true)

    expect((await getRequest(vault, request.id))?.status).toBe('acknowledged')
    const events = await listRequestEvents(vault, request.id)
    expect(events.map((event) => [event.type, event.occurredAt, event.note])).toEqual([
      ['created', expect.any(String), undefined],
      ['sent', '2026-10-01', undefined],
      ['acknowledged', '2026-10-05', 'Zebediah got an auto-reply'],
    ])
    expect(containsText(test.fileBytes(), 'auto-reply')).toBe(false)
  })

  it('keeps the dates of a complaint in their own columns, and the complaint itself sealed', async () => {
    const request = await sent()
    const complaint = {
      templateId: 'au-complaint',
      templateVersion: 1,
      channel: 'post' as const,
      recipient: LETTER.recipient,
      subject: 'Privacy complaint about my request of 1 October 2026 (ref RM-7F3K2Q)',
      body: 'Quartermaine complains',
      templateBody: 'Quartermaine complains',
      basis: 'no_response' as const,
      responseDays: 30,
    }
    expect(await changeRequest(vault, request, { letter: { ...request.letter, complaint } })).toBe(true)
    const drafted = (await getRequest(vault, request.id))!
    expect(drafted).toMatchObject({ status: 'sent', complaintSentAt: null, complaintDueAt: null })
    expect(drafted.letter.complaint).toEqual(complaint)

    expect(
      await changeRequest(vault, drafted, {
        complaintSentAt: '2026-11-02',
        complaintDueAt: '2026-12-02',
        event: { type: 'complaint_sent', occurredAt: '2026-11-02' },
      })
    ).toBe(true)
    expect(await getRequest(vault, request.id)).toMatchObject({
      status: 'sent',
      sentAt: '2026-10-01',
      dueAt: '2026-10-31',
      complaintSentAt: '2026-11-02',
      complaintDueAt: '2026-12-02',
    })
    expect(containsText(test.fileBytes(), 'complains')).toBe(false)
  })

  it('changes the sent and due dates, and keeps what an event says beside its note', async () => {
    const request = await sent()
    await changeRequest(vault, request, {
      sentAt: '2026-10-03',
      dueAt: '2026-11-02',
      event: { type: 'sent_date_corrected', occurredAt: '2026-10-09', detail: { from: '2026-10-01', to: '2026-10-03' } },
    })
    expect(await getRequest(vault, request.id)).toMatchObject({ sentAt: '2026-10-03', dueAt: '2026-11-02' })
    expect((await listRequestEvents(vault, request.id)).at(-1)).toMatchObject({
      type: 'sent_date_corrected',
      detail: { from: '2026-10-01', to: '2026-10-03' },
    })
  })

  it('does nothing when the request has changed since it was read', async () => {
    const request = await sent()
    await changeRequest(vault, request, { status: 'closed', event: { type: 'closed', occurredAt: '2026-10-06' } })

    // `request` is now a stale copy: still "sent", with the earlier timestamp.
    expect(
      await changeRequest(vault, request, {
        status: 'acknowledged',
        event: { type: 'acknowledged', occurredAt: '2026-10-07' },
      })
    ).toBe(false)
    expect((await getRequest(vault, request.id))?.status).toBe('closed')
    expect(await listRequestEvents(vault, request.id)).toHaveLength(3)
  })

  it('gives every change a later timestamp than the one before', async () => {
    let request = await sent()
    const seen = [request.updatedAt]
    for (const status of ['acknowledged', 'action_required', 'acknowledged'] as const) {
      await changeRequest(vault, request, { status })
      request = (await getRequest(vault, request.id))!
      seen.push(request.updatedAt)
    }
    expect([...seen].sort()).toEqual(seen)
    expect(new Set(seen).size).toBe(seen.length)
  })
})

describe('listRequestSummaries', () => {
  it('gives each request its complaint dates and the kinds and dates of its events, and no notes', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, { sentAt: '2026-10-01', dueAt: '2026-10-31' })
    const request = (await getRequest(vault, created.id))!
    await changeRequest(vault, request, {
      status: 'refused',
      complaintSentAt: '2026-11-02',
      complaintDueAt: '2026-12-02',
      event: { type: 'refused', occurredAt: '2026-10-20', note: 'Zebediah was told no' },
    })
    const other = await createRequest(vault, newRequest({ refToken: 'RM-222222' }))

    const summaries = listRequestSummaries(vault)
    expect(summaries.find((summary) => summary.id === created.id)).toMatchObject({
      status: 'refused',
      complaintSentAt: '2026-11-02',
      complaintDueAt: '2026-12-02',
      events: [
        { type: 'created', occurredAt: expect.any(String) },
        { type: 'sent', occurredAt: '2026-10-01' },
        { type: 'refused', occurredAt: '2026-10-20' },
      ],
    })
    expect(summaries.find((summary) => summary.id === other.id)).toMatchObject({
      complaintSentAt: null,
      complaintDueAt: null,
      events: [{ type: 'created', occurredAt: expect.any(String) }],
    })
    expect(JSON.stringify(summaries)).not.toContain('told no')
  })


  it('lists requests newest first with the broker name and no sealed content', async () => {
    const first = await createRequest(vault, newRequest())
    const second = await createRequest(vault, newRequest({ kind: 'access', refToken: 'RM-222222' }))
    getDb().run("UPDATE requests SET created_at = '2026-11-01T00:00:00.000Z' WHERE id = ?", first.id)

    const summaries = listRequestSummaries(vault)
    expect(summaries.map((summary) => summary.id)).toEqual([second.id, first.id])
    expect(summaries[0]).toMatchObject({
      brokerSlug: 'equifax-marketing-au',
      brokerName: 'Equifax Australia Marketing Services',
      status: 'draft',
      refToken: 'RM-222222',
      sentAt: null,
      dueAt: null,
    })
    expect(JSON.stringify(summaries)).not.toContain('Zebediah')
  })
})

describe('listEveryoneSummaries', () => {
  it('lists the requests of every person with whose each one is, newest first, and nothing sealed', async () => {
    const second = actingAs(await createProfile(vault, SECOND_PROFILE, { after: 1 }))
    const his = await createRequest(vault, newRequest())
    await markRequestSent(vault, his, { sentAt: '2026-10-01', dueAt: '2026-10-31' })
    const hers = await createRequest(second, newRequest({ kind: 'access', refToken: 'RM-222222' }))
    await changeRequest(second, hers, { event: { type: 'note', occurredAt: '2026-11-02', note: 'Marigold wrote this' } })
    getDb().run("UPDATE requests SET created_at = '2026-09-01T00:00:00.000Z' WHERE id = ?", his.id)

    const everyone = listEveryoneSummaries()
    expect(everyone.map((summary) => [summary.id, summary.profileId])).toEqual([
      [hers.id, second.profileId],
      [his.id, profileId],
    ])
    expect(everyone[1]).toMatchObject({
      brokerName: 'Equifax Australia Marketing Services',
      status: 'sent',
      sentAt: '2026-10-01',
      events: [
        { type: 'created', occurredAt: expect.any(String) },
        { type: 'sent', occurredAt: '2026-10-01' },
      ],
    })
    // Each request has its own events and nobody else's.
    expect(everyone[0].events.map((event) => event.type)).toEqual(['created', 'note'])
    // What the two people's own lists hold, together.
    expect(everyone.map((summary) => summary.id).sort()).toEqual(
      [...listRequestSummaries(vault), ...listRequestSummaries(second)].map((summary) => summary.id).sort()
    )
    // Readable columns only: no name, no letter, no note.
    const text = JSON.stringify(everyone)
    for (const sealed of ['Zebediah', 'Marigold', 'Quartermaine', 'example.test', 'wrote this']) {
      expect(text).not.toContain(sealed)
    }
  })
})

describe('request events', () => {
  it('seals the note and cannot be rewritten', async () => {
    const created = await createRequest(vault, newRequest())
    await appendRequestEvent(vault, {
      requestId: created.id,
      type: 'note',
      occurredAt: '2026-12-02',
      note: 'Zebediah rang them',
    })
    const events = await listRequestEvents(vault, created.id)
    expect(events.at(-1)).toMatchObject({ type: 'note', note: 'Zebediah rang them' })
    expect(() => getDb().run("UPDATE request_events SET type = 'other'")).toThrow(/append-only/)
  })
})

describe('a request whose sealed part cannot be opened', () => {
  /** Changes one character in the middle of the sealed value, as a damaged file would have it. */
  function damage(id: string): void {
    const row = getDb().get<{ sealed: string }>('SELECT sealed FROM requests WHERE id = ?', id)!
    const at = row.sealed.length - 20
    const other = row.sealed[at] === 'A' ? 'B' : 'A'
    getDb().run('UPDATE requests SET sealed = ? WHERE id = ?', row.sealed.slice(0, at) + other + row.sealed.slice(at + 1), id)
  }

  it('says so with an error of its own kind, which says nothing of the content', async () => {
    const created = await createRequest(vault, newRequest())
    damage(created.id)

    const failure = await getRequest(vault, created.id).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(SealedValueError)
    expect((failure as Error).message).toBe('Could not open the sealed value for requests')
    expect((failure as Error).message).not.toContain('Quartermaine')
  })

  it('can still be named from its readable columns, and leaves every other request alone', async () => {
    const damaged = await createRequest(vault, newRequest())
    const other = await createRequest(vault, newRequest({ kind: 'access', refToken: 'RM-222222' }))
    damage(damaged.id)

    expect(getRequestSummary(vault, damaged.id)).toMatchObject({
      id: damaged.id,
      refToken: 'RM-7F3K2Q',
      brokerName: 'Equifax Australia Marketing Services',
      kind: 'stop_marketing',
      status: 'draft',
    })
    expect(getRequestSummary(vault, 'missing')).toBeNull()
    expect(listRequestSummaries(vault)).toHaveLength(2)
    expect((await getRequest(vault, other.id))?.letter).toEqual(LETTER)
    // A draft that cannot be read can still be thrown away.
    expect(discardDraft(vault, damaged.id)).toBe(true)
  })
})

describe('the database file', () => {
  it('holds none of the letter or the persona in readable form', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    await appendRequestEvent(vault, {
      requestId: created.id,
      type: 'note',
      occurredAt: '2026-12-02',
      note: 'Quartermaine followed up',
    })

    const row = getDb().get<Record<string, unknown>>('SELECT * FROM requests')
    expect(String(row?.sealed)).toMatch(/^s1\./)

    const bytes = test.fileBytes()
    for (const secret of [PERSONA.firstName, PERSONA.lastName, PERSONA.email, 'GPO Box 13294\nBRISBANE']) {
      expect(containsText(bytes, secret), secret).toBe(false)
    }
  })
})
