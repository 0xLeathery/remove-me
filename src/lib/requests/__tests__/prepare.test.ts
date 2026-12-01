import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/lib/db'
import { PERSONA, createTestVault, vault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import { getContactMailbox } from '@/lib/db/repositories/identifiers'
import { saveMinimalProfile } from '@/lib/db/repositories/profiles'
import { getRequest, listRequestSummaries } from '@/lib/db/repositories/requests'
import { markSent, prepareRequest } from '../prepare'
import { REF_PATTERN } from '../ref'
import { auApp7 } from '../templates/au-app7'

let test: TestVault

beforeEach(async () => {
  test = await createTestVault()
})

afterEach(() => {
  test.cleanup()
})

const TODAY = '2026-12-01'

describe('prepareRequest', () => {
  it('needs a profile first', async () => {
    expect(await prepareRequest(vault, 'equifax-marketing-au', TODAY)).toEqual({
      ok: false,
      reason: 'no_profile',
    })
    expect(listRequestSummaries()).toHaveLength(0)
  })

  it('drafts the APP 7 letter to Equifax Australia Marketing Services by post', async () => {
    const profile = await saveMinimalProfile(vault, { ...PERSONA })
    const mailbox = await getContactMailbox(vault, profile.id)

    const result = await prepareRequest(vault, 'equifax-marketing-au', TODAY)
    if (!result.ok) throw new Error(result.reason)

    const request = await getRequest(vault, result.id)
    expect(request).toMatchObject({
      profileId: profile.id,
      brokerSlug: 'equifax-marketing-au',
      kind: 'stop_marketing',
      legalBasis: 'APP 7',
      channel: 'post',
      status: 'draft',
      templateId: 'au-app7',
      templateVersion: 1,
    })
    expect(request?.refToken).toMatch(REF_PATTERN)

    const expected = auApp7.render({
      ref: request!.refToken,
      date: TODAY,
      recipientName: 'Equifax Australia Marketing Services Pty Limited',
      postalAddress: 'GPO Box 13294\nBRISBANE QLD 4001',
      fullName: 'Zebediah Quartermaine',
      contactEmail: 'zeb.quartermaine@example.test',
      responseDays: 30,
    })
    expect(request?.letter).toEqual({
      recipient: {
        name: 'Equifax Australia Marketing Services Pty Limited',
        postalAddress: 'Equifax Australia Marketing Services Pty Limited\nGPO Box 13294\nBRISBANE QLD 4001',
      },
      subject: expected.subject,
      body: expected.body,
      identifierIds: [mailbox!.id],
      responseDays: 30,
    })
    expect(request?.letter.body).toContain('1 December 2026\n\nPrivacy Officer\nEquifax Australia Marketing Services Pty Limited\nGPO Box 13294\nBRISBANE QLD 4001\n\nDear Privacy Officer,')
  })

  it('gives each request its own reference', async () => {
    await saveMinimalProfile(vault, { ...PERSONA })
    await prepareRequest(vault, 'equifax-marketing-au', TODAY)
    await prepareRequest(vault, 'equifax-marketing-au', TODAY)
    const refs = listRequestSummaries().map((summary) => summary.refToken)
    expect(new Set(refs).size).toBe(2)
  })

  it('writes no letter to a broker that only takes its own web form', async () => {
    await saveMinimalProfile(vault, { ...PERSONA })
    expect(await prepareRequest(vault, 'experian-au', TODAY)).toEqual({
      ok: false,
      reason: 'no_letter_channel',
    })
    expect(listRequestSummaries()).toHaveLength(0)
  })

  it('refuses an unknown broker', async () => {
    await saveMinimalProfile(vault, { ...PERSONA })
    expect(await prepareRequest(vault, 'nobody', TODAY)).toEqual({ ok: false, reason: 'unknown_broker' })
  })

  it('refuses a profile outside the places the broker covers', async () => {
    await saveMinimalProfile(vault, { ...PERSONA, jurisdiction: 'NZ-AUK' })
    expect(await prepareRequest(vault, 'equifax-marketing-au', TODAY)).toEqual({
      ok: false,
      reason: 'not_covered',
    })
  })
})

describe('markSent', () => {
  async function draft(): Promise<string> {
    await saveMinimalProfile(vault, { ...PERSONA })
    const result = await prepareRequest(vault, 'equifax-marketing-au', TODAY)
    if (!result.ok) throw new Error(result.reason)
    return result.id
  }

  it('sets the due date 30 days after the sent date', async () => {
    const id = await draft()
    expect(await markSent(vault, id, { sentDate: '2026-12-01' }, TODAY)).toEqual({ ok: true })
    expect(await getRequest(vault, id)).toMatchObject({
      status: 'sent',
      sentAt: '2026-12-01',
      dueAt: '2026-12-31',
    })
  })

  it('accepts a sent date in the past', async () => {
    const id = await draft()
    expect(await markSent(vault, id, { sentDate: '2026-10-31' }, TODAY)).toEqual({ ok: true })
    expect((await getRequest(vault, id))?.dueAt).toBe('2026-11-30')
  })

  it('stores overdue nowhere: only the dates and the status', async () => {
    const id = await draft()
    await markSent(vault, id, { sentDate: '2026-10-31' }, TODAY)
    const row = getDb().get<Record<string, unknown>>('SELECT * FROM requests WHERE id = ?', id)
    expect(row?.status).toBe('sent')
    expect(Object.keys(row ?? {}).some((column) => column.includes('overdue'))).toBe(false)
  })

  it('refuses a sent date in the future or one that is not a date', async () => {
    const id = await draft()
    expect(await markSent(vault, id, { sentDate: '2026-12-03' }, TODAY)).toEqual({
      ok: false,
      reason: 'future_date',
    })
    expect(await markSent(vault, id, { sentDate: '03/12/2026' }, TODAY)).toEqual({
      ok: false,
      reason: 'invalid_date',
    })
    expect((await getRequest(vault, id))?.status).toBe('draft')
  })

  it('reports a request that is missing or already sent', async () => {
    const id = await draft()
    expect(await markSent(vault, 'missing', { sentDate: TODAY }, TODAY)).toEqual({
      ok: false,
      reason: 'not_found',
    })
    await markSent(vault, id, { sentDate: TODAY }, TODAY)
    expect(await markSent(vault, id, { sentDate: TODAY }, TODAY)).toEqual({
      ok: false,
      reason: 'not_draft',
    })
  })
})
