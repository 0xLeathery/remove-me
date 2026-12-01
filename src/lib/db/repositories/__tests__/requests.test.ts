import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/lib/db'
import { listBrokers } from '@/lib/registry'
import { createProfile } from '../profiles'
import { appendRequestEvent, listRequestEvents } from '../request-events'
import {
  createRequest,
  getRequest,
  listRequestSummaries,
  markRequestSent,
  refTokenExists,
  saveDraftLetter,
  type NewRequest,
} from '../requests'
import { MINIMAL_PROFILE, PERSONA, containsText, createTestVault, vault, type TestVault } from './helpers'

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
    profileId,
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

beforeEach(async () => {
  test = await createTestVault()
  listBrokers() // puts the registry brokers in the table
  profileId = (await createProfile(vault, MINIMAL_PROFILE)).id
})

afterEach(() => {
  test.cleanup()
})

describe('createRequest', () => {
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
    await expect(createRequest(vault, newRequest())).rejects.toThrow()
    expect(listRequestSummaries()).toHaveLength(1)
  })

  it('refuses a broker that is not in the table', async () => {
    await expect(createRequest(vault, newRequest({ brokerSlug: 'nobody' }))).rejects.toThrow()
  })

  it('returns null for an unknown ID', async () => {
    expect(await getRequest(vault, 'missing')).toBeNull()
  })
})

describe('saveDraftLetter', () => {
  it('replaces the subject and body of a draft and keeps the rest', async () => {
    const created = await createRequest(vault, newRequest())
    expect(await saveDraftLetter(vault, created.id, { subject: 'New subject', body: 'New body' })).toBe(true)
    const found = await getRequest(vault, created.id)
    expect(found?.letter).toEqual({ ...LETTER, subject: 'New subject', body: 'New body' })
  })

  it('does not change a request that has been sent', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created.id, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    expect(await saveDraftLetter(vault, created.id, { subject: 'Late', body: 'Late' })).toBe(false)
    expect((await getRequest(vault, created.id))?.letter.subject).toBe(LETTER.subject)
  })
})

describe('markRequestSent', () => {
  it('moves a draft to sent with its dates and records the event', async () => {
    const created = await createRequest(vault, newRequest())
    expect(
      await markRequestSent(vault, created.id, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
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
    await markRequestSent(vault, created.id, {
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
    await markRequestSent(vault, created.id, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
    expect(
      await markRequestSent(vault, created.id, { sentAt: '2026-12-05', dueAt: '2027-01-04' })
    ).toBe(false)
    expect((await getRequest(vault, created.id))?.sentAt).toBe('2026-12-01')
    expect(await listRequestEvents(vault, created.id)).toHaveLength(2)
    expect(await markRequestSent(vault, 'missing', { sentAt: '2026-12-01', dueAt: '2026-12-31' })).toBe(false)
  })
})

describe('listRequestSummaries', () => {
  it('lists requests newest first with the broker name and no sealed content', async () => {
    const first = await createRequest(vault, newRequest())
    const second = await createRequest(vault, newRequest({ refToken: 'RM-222222' }))
    getDb().run("UPDATE requests SET created_at = '2026-11-01T00:00:00.000Z' WHERE id = ?", first.id)

    const summaries = listRequestSummaries()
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

describe('the database file', () => {
  it('holds none of the letter or the persona in readable form', async () => {
    const created = await createRequest(vault, newRequest())
    await markRequestSent(vault, created.id, { sentAt: '2026-12-01', dueAt: '2026-12-31' })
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
