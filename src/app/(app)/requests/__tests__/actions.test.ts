import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import { closeDb, getDb } from '@/lib/db'
import { addDays, todayIso } from '@/lib/dates'
import { MINIMAL_PROFILE, vault } from '@/lib/db/repositories/__tests__/helpers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { getRequest, listRequestSummaries } from '@/lib/db/repositories/requests'
import { prepareRequest } from '@/lib/requests/prepare'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { form, jar, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { discardDraftAction, markSentAction, markSubmittedAction, saveDraftAction } from '../actions'

let data: TestDataDir
let letterId: string
let formId: string

const TODAY = todayIso()

async function prepare(brokerSlug: string, channel: string): Promise<string> {
  const result = await prepareRequest(vault, { brokerSlug, kind: 'stop_marketing', channel, today: TODAY })
  if (!result.ok) throw new Error(result.reason)
  return result.id
}

beforeEach(async () => {
  data = useTestDataDir('request-actions')
  const { sessionToken } = await createVault('correct horse battery staple', {
    kdfParams: { N: 2 ** 14, r: 8, p: 1 },
  })
  jar.set(SESSION_COOKIE, sessionToken)
  await createProfile(vault, MINIMAL_PROFILE)
  letterId = await prepare('equifax-marketing-au', 'email')
  formId = await prepare('experian-au', 'web_form')
  revalidated.length = 0
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

async function redirectOf(call: Promise<unknown>): Promise<string> {
  try {
    const state = (await call) as { error?: string }
    return `NO REDIRECT: ${state.error}`
  } catch (error) {
    return (error as Error).message
  }
}

const wording = (fields: Record<string, string> = {}) =>
  form({ id: letterId, subject: 'A subject', body: 'My own words.', today: TODAY, sentDate: TODAY, ...fields })

describe('saveDraftAction', () => {
  it('saves the edited subject and body', async () => {
    expect(await saveDraftAction({}, wording({ body: 'Line one.\r\nLine two.' }))).toEqual({ saved: true })
    expect((await getRequest(vault, letterId))?.letter).toMatchObject({
      subject: 'A subject',
      body: 'Line one.\nLine two.',
    })
  })

  it('refuses a body that is empty or only white space', async () => {
    const before = (await getRequest(vault, letterId))?.letter.body
    for (const body of ['', '   ', ' \r\n\t\n ']) {
      expect(await saveDraftAction({}, wording({ body })), JSON.stringify(body)).toEqual({ error: 'The letter is empty.' })
    }
    expect((await getRequest(vault, letterId))?.letter.body).toBe(before)
  })

  it('has no letter to save on a web-form request', async () => {
    expect((await saveDraftAction({}, wording({ id: formId }))).error).toMatch(/can no longer be changed/i)
  })
})

describe('markSentAction', () => {
  it('records the letter as sent with the wording on screen', async () => {
    expect(await redirectOf(markSentAction({}, wording()))).toBe('REDIRECT:/dashboard')
    expect(await getRequest(vault, letterId)).toMatchObject({
      status: 'sent',
      sentAt: TODAY,
      dueAt: addDays(TODAY, 30),
      letter: { subject: 'A subject', body: 'My own words.' },
    })
  })

  it('refuses a body that is only white space', async () => {
    expect(await markSentAction({}, wording({ body: ' \n ' }))).toEqual({ error: 'The letter is empty.' })
    expect((await getRequest(vault, letterId))?.status).toBe('draft')
  })

  it('refuses a sent date in the future or more than a year back', async () => {
    expect((await markSentAction({}, wording({ sentDate: addDays(TODAY, 3) }))).error).toMatch(/future/i)
    expect((await markSentAction({}, wording({ sentDate: addDays(TODAY, -400) }))).error).toMatch(/more than a year/i)
    expect((await markSentAction({}, wording({ sentDate: '' }))).error).toMatch(/enter the date/i)
    expect((await getRequest(vault, letterId))?.status).toBe('draft')
  })

  it("refuses when the device's date is more than a day from the server's", async () => {
    for (const today of [addDays(TODAY, 2), addDays(TODAY, -2), '']) {
      expect((await markSentAction({}, wording({ today }))).error, today).toMatch(/date on this device/i)
    }
    expect((await getRequest(vault, letterId))?.status).toBe('draft')
  })

  it("accepts the device's date when it is a day ahead of the server's", async () => {
    const tomorrow = addDays(TODAY, 1)
    expect(await redirectOf(markSentAction({}, wording({ today: tomorrow, sentDate: tomorrow })))).toBe(
      'REDIRECT:/dashboard'
    )
    expect((await getRequest(vault, letterId))?.sentAt).toBe(tomorrow)
  })

  it('is not the way to record a web form', async () => {
    expect((await markSentAction({}, wording({ id: formId }))).error).toMatch(/web form/i)
    expect((await getRequest(vault, formId))?.status).toBe('draft')
  })
})

describe('markSubmittedAction', () => {
  const submitted = (fields: Record<string, string> = {}) =>
    form({ id: formId, today: TODAY, sentDate: TODAY, ...fields })

  it('records the web form as submitted, due after the usual time', async () => {
    expect(await redirectOf(markSubmittedAction({}, submitted({ sentDate: addDays(TODAY, -2) })))).toBe(
      'REDIRECT:/dashboard'
    )
    expect(await getRequest(vault, formId)).toMatchObject({
      status: 'sent',
      channel: 'web_form',
      sentAt: addDays(TODAY, -2),
      dueAt: addDays(TODAY, 28),
    })
    expect(revalidated).toContain('/dashboard')
  })

  it('applies the same rules to the date', async () => {
    expect((await markSubmittedAction({}, submitted({ sentDate: addDays(TODAY, 3) }))).error).toMatch(/future/i)
    expect((await markSubmittedAction({}, submitted({ sentDate: addDays(TODAY, -400) }))).error).toMatch(/more than a year/i)
    expect((await markSubmittedAction({}, submitted({ today: addDays(TODAY, 5) }))).error).toMatch(/date on this device/i)
    expect((await getRequest(vault, formId))?.status).toBe('draft')
  })

  it('is not the way to record a letter', async () => {
    expect((await markSubmittedAction({}, submitted({ id: letterId }))).error).toMatch(/letter/i)
    expect((await getRequest(vault, letterId))?.status).toBe('draft')
  })

  it('reports a request that does not exist', async () => {
    expect((await markSubmittedAction({}, submitted({ id: 'missing' }))).error).toMatch(/no longer exists/i)
  })
})

describe('discardDraftAction', () => {
  it('removes the draft and its history and returns to the list', async () => {
    expect(await redirectOf(discardDraftAction({}, form({ id: letterId })))).toBe('REDIRECT:/requests')
    expect(await getRequest(vault, letterId)).toBeNull()
    expect(listRequestSummaries().map((summary) => summary.id)).toEqual([formId])
    expect(getDb().all('SELECT id FROM request_events WHERE request_id = ?', letterId)).toEqual([])
    expect(revalidated).toEqual(expect.arrayContaining(['/requests', '/dashboard']))
  })

  it('never removes a request that has been sent', async () => {
    await redirectOf(markSentAction({}, wording()))
    expect((await discardDraftAction({}, form({ id: letterId }))).error).toMatch(/only a draft/i)
    expect((await getRequest(vault, letterId))?.status).toBe('sent')
  })

  it('reports a request that does not exist', async () => {
    expect((await discardDraftAction({}, form({ id: 'missing' }))).error).toMatch(/only a draft/i)
    expect((await discardDraftAction({}, form({}))).error).toMatch(/only a draft/i)
  })
})
