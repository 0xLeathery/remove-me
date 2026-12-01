import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import { closeDb, getDb } from '@/lib/db'
import { addDays, formatLongDate, todayIso } from '@/lib/dates'
import { MINIMAL_PROFILE, vault } from '@/lib/db/repositories/__tests__/helpers'
import { replaceEmails, replacePhones } from '@/lib/db/repositories/identifiers'
import { createProfile, getFirstProfile, updateProfileName } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { getRequest, listRequestSummaries } from '@/lib/db/repositories/requests'
import { detailsStamp, webFormDisclosure } from '@/lib/requests/disclosed'
import { prepareRequest } from '@/lib/requests/prepare'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { CHANGED_ELSEWHERE, DETAILS_CHANGED } from '@/lib/requests/version'
import { form as plainForm, jar, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { getRegistry } from '@/lib/registry'
import { useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import {
  correctSentDateAction,
  discardComplaintAction,
  discardDraftAction,
  dismissRecheckAction,
  markComplaintSentAction,
  markLodgedAction,
  markSentAction,
  markSubmittedAction,
  prepareAgainAction,
  prepareComplaintAction,
  recordReplyAction,
  rewriteLetterAction,
  saveComplaintAction,
  saveDraftAction,
  saveOutcomeAction,
  updateComplaintRecipientAction,
  updateRecipientAction,
} from '../actions'

let data: TestDataDir
let registry: FixtureRegistry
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
  // Its own copy of the registry in memory, so a test can change an entry.
  registry = useFixtureRegistry()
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
  registry.cleanup()
  data.cleanup()
})

/** Changes the broker's entry in memory, the way an edited registry file would after a restart. */
function entry(slug: string) {
  return getRegistry().brokers.find((broker) => broker.slug === slug)!
}

/** The version a page that has just read this request would send back with a write. */
function versionNow(id: string): string {
  return getDb().get<{ updated_at: string }>('SELECT updated_at FROM requests WHERE id = ?', id)?.updated_at ?? ''
}

/**
 * The form a page posts. Unless the test gives a `version` of its own, the
 * form carries the request's version as it is now: a page that has just
 * been loaded.
 */
function form(fields: Record<string, string>): FormData {
  return plainForm({ ...(fields.id && fields.version === undefined ? { version: versionNow(fields.id) } : {}), ...fields })
}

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

/** A letter in the person's own words that still gives their name and contact email. */
const SIGNED = 'My own words.\n\nZebediah Quartermaine\nzeb.quartermaine@example.test'

describe('saveDraftAction', () => {
  it('saves the edited subject and body', async () => {
    const saved = await saveDraftAction({}, wording({ body: 'Line one.\r\nLine two.' }))
    const stored = await getRequest(vault, letterId)
    // With the version the page's next write must carry.
    expect(saved).toEqual({ saved: true, version: stored?.updatedAt })
    expect(stored?.letter).toMatchObject({
      subject: 'A subject',
      body: 'Line one.\nLine two.',
    })
  })

  it('saves nothing from a page that read the draft before it was changed elsewhere, and says so', async () => {
    const asTabTwoReadIt = versionNow(letterId)
    // The first tab saves.
    const first = await saveDraftAction({}, wording({ body: 'The first tab.' }))
    expect(first.saved).toBe(true)
    const stored = await getRequest(vault, letterId)
    revalidated.length = 0

    // The second tab still holds the version it was loaded with.
    expect(await saveDraftAction({}, wording({ body: 'The second tab.', version: asTabTwoReadIt }))).toEqual({
      error: CHANGED_ELSEWHERE,
      stale: true,
    })
    // And so does a form with no version at all.
    expect(await saveDraftAction({}, wording({ version: '' }))).toEqual({ error: CHANGED_ELSEWHERE, stale: true })
    expect(await getRequest(vault, letterId)).toEqual(stored)
    expect(revalidated).toEqual([])

    // The first tab goes on with the version its save gave back.
    expect((await saveDraftAction({}, wording({ body: 'The first tab again.', version: first.version! }))).saved).toBe(true)
  })

  it('refuses a body that is empty, only white space, or only characters that cannot be seen', async () => {
    const before = (await getRequest(vault, letterId))?.letter.body
    // A zero-width space, a byte-order mark, a no-break space, and a mix.
    for (const body of ['', '   ', ' \r\n\t\n ', '\u200B', '\uFEFF', '\u00A0', ' \u200B\n\uFEFF\u00A0\u2060\u200D ']) {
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

  it('records nothing from a page that read the draft before it was changed elsewhere, and says so', async () => {
    const asTabTwoReadIt = versionNow(letterId)
    await saveDraftAction({}, wording({ body: 'The newer letter.' }))
    const stored = await getRequest(vault, letterId)

    for (const version of [asTabTwoReadIt, '']) {
      expect(await markSentAction({}, wording({ body: 'The older letter.', version }))).toEqual({
        error: CHANGED_ELSEWHERE,
        stale: true,
      })
    }
    expect(await getRequest(vault, letterId)).toEqual(stored)
    expect((await listRequestEvents(vault, letterId)).map((event) => event.type)).toEqual(['created'])
  })

  it('refuses a body that is only white space or only characters that cannot be seen', async () => {
    for (const body of [' \n ', '\u200B', '\uFEFF', '\u00A0', ' \u200B\n\uFEFF\u00A0\u2060\u200D ']) {
      expect(await markSentAction({}, wording({ body })), JSON.stringify(body)).toEqual({ error: 'The letter is empty.' })
    }
    expect((await getRequest(vault, letterId))?.status).toBe('draft')
  })

  it('refuses a subject that is only characters that cannot be seen', async () => {
    for (const subject of ['\u200B', '\uFEFF\u200B']) {
      expect(await saveDraftAction({}, wording({ subject }))).toEqual({ error: 'The subject is empty.' })
      expect(await markSentAction({}, wording({ subject }))).toEqual({ error: 'The subject is empty.' })
    }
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
  /** What the guided page sends back for the details it showed: the stamp of the list as it is now. */
  const shownNow = async (id: string = formId) => detailsStamp((await webFormDisclosure(vault, (await getRequest(vault, id))!)).list)
  /** The form of a guided page loaded just now. */
  const submitted = async (fields: Record<string, string> = {}) =>
    form({ id: formId, today: TODAY, sentDate: TODAY, details: await shownNow(), ...fields })

  it('records the web form as submitted, due after the usual time', async () => {
    expect(await redirectOf(markSubmittedAction({}, await submitted({ sentDate: addDays(TODAY, -2) })))).toBe(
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
    expect((await markSubmittedAction({}, await submitted({ sentDate: addDays(TODAY, 3) }))).error).toMatch(/future/i)
    expect((await markSubmittedAction({}, await submitted({ sentDate: addDays(TODAY, -400) }))).error).toMatch(/more than a year/i)
    expect((await markSubmittedAction({}, await submitted({ today: addDays(TODAY, 5) }))).error).toMatch(/date on this device/i)
    expect((await getRequest(vault, formId))?.status).toBe('draft')
  })

  it('records nothing from a page that read the draft before it was changed, or that sends no version', async () => {
    const before = versionNow(formId)
    entry('experian-au').channels = [{ type: 'web_form', url: 'https://example.test/a-newer-form' }]
    expect(await updateRecipientAction({}, plainForm({ id: formId }))).toEqual({ saved: true })

    for (const version of [before, '']) {
      expect(
        await markSubmittedAction({}, plainForm({ id: formId, today: TODAY, sentDate: TODAY, version, details: await shownNow() }))
      ).toEqual({
        error: CHANGED_ELSEWHERE,
        stale: true,
      })
    }
    expect((await getRequest(vault, formId))?.status).toBe('draft')
  })

  it('records nothing when the details changed after the page showed them: the record is what was shown', async () => {
    const profile = (await getFirstProfile(vault))!
    const page = await submitted()
    const shown = (await webFormDisclosure(vault, (await getRequest(vault, formId))!)).list
    expect(shown).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: 'zeb.quartermaine@example.test' },
    ])

    // The person changes their contact email (in another tab) after the guide was shown, and before pressing.
    await replaceEmails(vault, profile.id, [{ address: 'zq.new@example.test', isContact: true }])
    // The request's row has not changed: only what it would disclose has.
    expect(page.get('version')).toBe(versionNow(formId))

    expect(await markSubmittedAction({}, page)).toEqual({ error: DETAILS_CHANGED, stale: true })
    expect(DETAILS_CHANGED).toBe(
      'Your details changed after this page was opened, so what it showed is not what would be recorded. Nothing was recorded. Reload the page, check what you entered in their form against the details as they are now, then record it.'
    )
    expect(await getRequest(vault, formId)).toMatchObject({ status: 'draft', sentAt: null })
    expect((await listRequestEvents(vault, formId)).map((event) => event.type)).toEqual(['created'])

    // A name changed the same way is caught too.
    await updateProfileName(vault, profile.id, { firstName: 'Zeb', lastName: 'Quartermaine' })
    expect(await markSubmittedAction({}, page)).toEqual({ error: DETAILS_CHANGED, stale: true })

    // The page loaded again shows the details as they are, and its press is recorded with exactly those.
    expect(await redirectOf(markSubmittedAction({}, await submitted()))).toBe('REDIRECT:/dashboard')
    expect((await getRequest(vault, formId))?.letter.disclosed).toEqual([
      { label: 'Name', value: 'Zeb Quartermaine' },
      { label: 'Email', value: 'zq.new@example.test' },
    ])
  })

  it('still records it when something the request does not give was changed', async () => {
    const profile = (await getFirstProfile(vault))!
    const page = await submitted()
    // A phone number is added to the profile. This request gives the name and the contact email only.
    await replacePhones(vault, profile.id, [{ number: '+61491570156' }])
    expect(await redirectOf(markSubmittedAction({}, page))).toBe('REDIRECT:/dashboard')
  })

  it('takes no press from a form that does not say what its page showed', async () => {
    for (const details of [undefined, '', 'made-up', (await shownNow()).slice(0, -2)]) {
      const fields: Record<string, string> = { id: formId, today: TODAY, sentDate: TODAY }
      if (details !== undefined) fields.details = details
      expect(await markSubmittedAction({}, form(fields)), String(details)).toEqual({ error: DETAILS_CHANGED, stale: true })
    }
    expect((await getRequest(vault, formId))?.status).toBe('draft')
  })

  it('makes a stamp that says nothing by itself and is the same for the same details', async () => {
    const list = [{ label: 'Name', value: 'Zebediah Quartermaine' }]
    const stamp = detailsStamp(list)
    expect(stamp).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(detailsStamp([{ label: 'Name', value: 'Zebediah Quartermaine' }])).toBe(stamp)
    expect(detailsStamp([{ label: 'Name', value: 'Zebediah Quartermaine ' }])).not.toBe(stamp)
    expect(detailsStamp([{ label: 'Former name', value: 'Zebediah Quartermaine' }])).not.toBe(stamp)
    expect(detailsStamp([])).not.toBe(stamp)
    // Not a plain digest of the details: it cannot be worked out, or checked, outside this server.
    const { createHash } = await import('node:crypto')
    for (const text of [JSON.stringify(list), JSON.stringify([['Name', 'Zebediah Quartermaine']])]) {
      expect(createHash('sha256').update(text).digest('base64url')).not.toBe(stamp)
    }
  })

  it('is not the way to record a letter', async () => {
    expect((await markSubmittedAction({}, await submitted({ id: letterId }))).error).toMatch(/letter/i)
    expect((await getRequest(vault, letterId))?.status).toBe('draft')
  })

  it('reports a request that does not exist', async () => {
    expect((await markSubmittedAction({}, await submitted({ id: 'missing' }))).error).toMatch(/no longer exists/i)
  })
})

describe('discardDraftAction', () => {
  it('removes the draft and its history and returns to the list', async () => {
    expect(await redirectOf(discardDraftAction({}, form({ id: letterId })))).toBe('REDIRECT:/requests')
    expect(await getRequest(vault, letterId)).toBeNull()
    expect(listRequestSummaries(vault).map((summary) => summary.id)).toEqual([formId])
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

describe('updateRecipientAction', () => {
  const NEW_EMAIL = 'privacy.requests@example.test'

  it('puts the address the registry gives now on the draft', async () => {
    const equifax = entry('equifax-marketing-au')
    equifax.channels = equifax.channels.map((channel) =>
      channel.type === 'email' ? { ...channel, address: NEW_EMAIL } : channel
    )

    expect(await updateRecipientAction({}, form({ id: letterId }))).toEqual({ saved: true })
    expect((await getRequest(vault, letterId))?.letter.recipient.email).toBe(NEW_EMAIL)
    expect(revalidated).toContain(`/requests/${letterId}`)
  })

  it('says so when there is nothing newer, and changes nothing', async () => {
    const before = (await getRequest(vault, letterId))?.letter
    expect((await updateRecipientAction({}, form({ id: letterId }))).error).toMatch(/already has the details/i)
    expect((await getRequest(vault, letterId))?.letter).toEqual(before)
  })

  it('does not touch a request that has been sent', async () => {
    await redirectOf(markSentAction({}, wording()))
    const equifax = entry('equifax-marketing-au')
    equifax.channels = equifax.channels.map((channel) =>
      channel.type === 'email' ? { ...channel, address: NEW_EMAIL } : channel
    )
    expect((await updateRecipientAction({}, form({ id: letterId }))).error).toMatch(/already been sent/i)
    expect((await getRequest(vault, letterId))?.letter.recipient.email).toBe('customercomplaintsAU@equifax.com')
  })

  it('reports a request that does not exist', async () => {
    expect((await updateRecipientAction({}, form({ id: 'missing' }))).error).toMatch(/no longer exists/i)
    expect((await updateRecipientAction({}, form({}))).error).toMatch(/no longer exists/i)
  })
})

describe('rewriteLetterAction', () => {
  const rename = async () => {
    const profile = (await getFirstProfile(vault))!
    await updateProfileName(vault, profile.id, { firstName: 'Zeb', lastName: profile.lastName })
  }
  const about = (fields: Record<string, string> = {}) => form({ id: letterId, today: TODAY, ...fields })

  it('writes the letter and its list again with the details the profile has now, losing the edited wording', async () => {
    await saveDraftAction({}, wording())
    await rename()
    revalidated.length = 0

    expect(await rewriteLetterAction({}, about())).toEqual({ saved: true })
    const letter = (await getRequest(vault, letterId))!.letter
    expect(letter.disclosed).toEqual([
      { label: 'Name', value: 'Zeb Quartermaine' },
      { label: 'Email', value: 'zeb.quartermaine@example.test' },
    ])
    expect(letter.body).toContain('Name: Zeb Quartermaine\n')
    expect(letter.body).not.toContain('My own words.')
    expect(letter.subject).not.toBe('A subject')
    expect(letter.body).toBe(letter.templateBody)
    expect(revalidated).toContain(`/requests/${letterId}`)
  })

  it('changes nothing while the letter carries the details the profile gives, and says so', async () => {
    await saveDraftAction({}, wording())
    expect((await rewriteLetterAction({}, about())).error).toMatch(/already carries/i)
    expect((await getRequest(vault, letterId))?.letter.body).toBe('My own words.')
  })

  it('is refused for a sent letter, a web form, a request that is not there and a device date that is off', async () => {
    await rename()
    expect((await rewriteLetterAction({}, about({ id: formId }))).error).toMatch(/has no letter/i)
    expect((await rewriteLetterAction({}, about({ id: 'missing' }))).error).toMatch(/no longer exists/i)
    expect((await rewriteLetterAction({}, about({ today: addDays(TODAY, 5) }))).error).toMatch(/date on this device/i)

    await redirectOf(markSentAction({}, wording({ body: SIGNED })))
    expect((await rewriteLetterAction({}, about())).error).toMatch(/already been sent/i)
    const sent = (await getRequest(vault, letterId))!
    expect(sent.letter.body).toBe(SIGNED)
    // The record is the list the letter was written with (and still carries), not the profile as it was when "sent" was pressed.
    expect(sent.letter.disclosed).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: 'zeb.quartermaine@example.test' },
    ])
  })
})

describe('a draft whose broker is no longer a checked entry', () => {
  it('cannot be recorded as sent, and says why', async () => {
    entry('equifax-marketing-au').verification = { status: 'unverified', origin: 'A test' }
    expect((await markSentAction({}, wording())).error).toMatch(/no longer a checked entry/i)
    expect((await getRequest(vault, letterId))?.status).toBe('draft')

    const experian = entry('experian-au')
    experian.channels = []
    const submitted = form({ id: formId, today: TODAY, sentDate: TODAY })
    expect((await markSubmittedAction({}, submitted)).error).toMatch(/no longer gives this way/i)
    expect((await getRequest(vault, formId))?.status).toBe('draft')
  })
})

describe('recordReplyAction', () => {
  const SENT = addDays(TODAY, -10)
  const reply = (fields: Record<string, string> = {}) =>
    form({ id: letterId, kind: 'acknowledged', date: TODAY, note: '', today: TODAY, ...fields })

  beforeEach(async () => {
    await redirectOf(markSentAction({}, wording({ sentDate: SENT, body: SIGNED })))
    revalidated.length = 0
  })

  it('records the reply with its date and note, and shows it on the pages that say where the request stands', async () => {
    expect(await recordReplyAction({}, reply({ note: 'An auto-reply came.' }))).toEqual({ saved: true })
    expect((await getRequest(vault, letterId))?.status).toBe('acknowledged')
    expect((await listRequestEvents(vault, letterId)).at(-1)).toMatchObject({
      type: 'acknowledged',
      occurredAt: TODAY,
      note: 'An auto-reply came.',
    })
    expect(revalidated).toEqual(expect.arrayContaining([`/requests/${letterId}`, '/requests', '/dashboard']))
  })

  it('refuses a reply on a draft', async () => {
    expect((await recordReplyAction({}, reply({ id: formId }))).error).toMatch(/only be recorded on a request that has been sent/i)
    expect((await getRequest(vault, formId))?.status).toBe('draft')
    expect(await listRequestEvents(vault, formId)).toHaveLength(1)
  })

  it('refuses a reply on a closed request', async () => {
    expect(await recordReplyAction({}, reply({ kind: 'closed' }))).toEqual({ saved: true })
    for (const kind of ['acknowledged', 'action_required', 'completed', 'refused', 'closed']) {
      expect((await recordReplyAction({}, reply({ kind }))).error, kind).toMatch(/cannot be recorded on this request/i)
    }
    expect((await getRequest(vault, letterId))?.status).toBe('closed')
    expect(await listRequestEvents(vault, letterId)).toHaveLength(3)
  })

  it('refuses a date before the request was sent, a date in the future and no date', async () => {
    expect((await recordReplyAction({}, reply({ date: addDays(SENT, -1) }))).error).toMatch(/before the request was sent/i)
    expect((await recordReplyAction({}, reply({ date: addDays(TODAY, 2) }))).error).toMatch(/future/i)
    expect((await recordReplyAction({}, reply({ date: '' }))).error).toMatch(/enter the date/i)
    expect((await getRequest(vault, letterId))?.status).toBe('sent')
  })

  it('refuses a date before the latest thing already recorded, and names that day', async () => {
    const acknowledged = addDays(TODAY, -4)
    expect(await recordReplyAction({}, reply({ date: acknowledged }))).toEqual({ saved: true })

    const early = await recordReplyAction({}, reply({ kind: 'refused', date: addDays(acknowledged, -1) }))
    expect(early.error).toBe(
      `The date cannot be before the latest thing already recorded on this request (${formatLongDate(acknowledged)}). The same day is fine.`
    )
    expect((await getRequest(vault, letterId))?.status).toBe('acknowledged')
    expect(await recordReplyAction({}, reply({ kind: 'refused', date: acknowledged }))).toEqual({ saved: true })
  })

  it('wants a choice, a note within the limit and a device date close to the server\'s', async () => {
    expect((await recordReplyAction({}, reply({ kind: '' }))).error).toMatch(/choose what happened/i)
    expect((await recordReplyAction({}, reply({ note: 'x'.repeat(2001) }))).error).toMatch(/2,000 characters/)
    expect((await recordReplyAction({}, reply({ today: addDays(TODAY, 4) }))).error).toMatch(/date on this device/i)
    expect((await recordReplyAction({}, reply({ kind: 'escalated' }))).error).toMatch(/cannot be recorded/i)
    expect((await recordReplyAction({}, reply({ id: 'missing' }))).error).toMatch(/no longer exists/i)
    expect((await getRequest(vault, letterId))?.status).toBe('sent')
  })
})

describe('correctSentDateAction', () => {
  const SENT = addDays(TODAY, -10)
  const corrected = (fields: Record<string, string> = {}) =>
    form({ id: letterId, sentDate: addDays(TODAY, -12), today: TODAY, ...fields })

  beforeEach(async () => {
    await redirectOf(markSentAction({}, wording({ sentDate: SENT, body: SIGNED })))
    revalidated.length = 0
  })

  it('moves the sent date and the due date and adds an event', async () => {
    expect(await correctSentDateAction({}, corrected())).toEqual({ saved: true })
    expect(await getRequest(vault, letterId)).toMatchObject({
      status: 'sent',
      sentAt: addDays(TODAY, -12),
      dueAt: addDays(TODAY, 18),
    })
    expect((await listRequestEvents(vault, letterId)).map((event) => event.type)).toEqual([
      'created',
      'sent',
      'sent_date_corrected',
    ])
    expect(revalidated).toContain('/dashboard')
  })

  it('is refused after a reply, on a draft, and for a date that breaks the rules', async () => {
    expect((await correctSentDateAction({}, corrected({ sentDate: addDays(TODAY, 3) }))).error).toMatch(/future/i)
    expect((await correctSentDateAction({}, corrected({ sentDate: addDays(TODAY, -400) }))).error).toMatch(/more than a year/i)
    expect((await correctSentDateAction({}, corrected({ sentDate: SENT }))).error).toMatch(/already recorded/i)
    expect((await correctSentDateAction({}, corrected({ id: formId }))).error).toMatch(/nothing recorded since/i)
    expect((await correctSentDateAction({}, corrected({ today: '' }))).error).toMatch(/date on this device/i)

    await recordReplyAction({}, form({ id: letterId, kind: 'acknowledged', date: TODAY, today: TODAY }))
    expect((await correctSentDateAction({}, corrected())).error).toMatch(/nothing recorded since/i)
    expect((await getRequest(vault, letterId))?.sentAt).toBe(SENT)
  })
})

describe('the complaint to the organisation', () => {
  /** Sent 40 days ago: overdue since ten days. */
  const SENT = addDays(TODAY, -40)
  const about = (fields: Record<string, string> = {}) => form({ id: letterId, today: TODAY, ...fields })
  const complaint = async () => (await getRequest(vault, letterId))?.letter.complaint

  beforeEach(async () => {
    await redirectOf(markSentAction({}, wording({ sentDate: SENT, body: SIGNED })))
    revalidated.length = 0
  })

  it('is prepared for an overdue request and opened', async () => {
    expect(await redirectOf(prepareComplaintAction({}, about()))).toBe(`REDIRECT:/requests/${letterId}/complaint`)
    expect(await complaint()).toMatchObject({
      channel: 'email',
      recipient: { email: 'customercomplaintsAU@equifax.com' },
      basis: 'no_response',
    })
    expect((await complaint())?.body).toContain('More than 39 days have passed since then')
  })

  it('is refused for a request that is not overdue or refused, and for a draft', async () => {
    await correctSentDateAction({}, form({ id: letterId, sentDate: addDays(TODAY, -29), today: TODAY }))
    expect((await prepareComplaintAction({}, about())).error).toMatch(/only for a request that is overdue or was refused/i)
    expect(await complaint()).toBeUndefined()

    expect((await prepareComplaintAction({}, about({ id: formId }))).error).toMatch(/overdue or was refused/i)
    expect((await prepareComplaintAction({}, about({ id: 'missing' }))).error).toMatch(/no longer exists/i)
    expect((await prepareComplaintAction({}, about({ today: addDays(TODAY, 9) }))).error).toMatch(/date on this device/i)
  })

  it('needs the reason for a refused request and carries it', async () => {
    await recordReplyAction({}, form({ id: letterId, kind: 'refused', date: addDays(TODAY, -3), today: TODAY }))
    expect((await prepareComplaintAction({}, about())).error).toMatch(/say why their response does not resolve/i)
    expect((await prepareComplaintAction({}, about({ reason: 'x'.repeat(2001) }))).error).toMatch(/2,000 characters/)
    expect(await complaint()).toBeUndefined()

    expect(await redirectOf(prepareComplaintAction({}, about({ reason: 'They answered a different question.' })))).toBe(
      `REDIRECT:/requests/${letterId}/complaint`
    )
    expect((await complaint())?.body).toContain('does not resolve my request: They answered a different question.')
  })

  it('says there is no address when the broker gives only a web form', async () => {
    const shown = detailsStamp((await webFormDisclosure(vault, (await getRequest(vault, formId))!)).list)
    expect(await redirectOf(markSubmittedAction({}, form({ id: formId, today: TODAY, sentDate: SENT, details: shown })))).toBe(
      'REDIRECT:/dashboard'
    )
    expect((await prepareComplaintAction({}, about({ id: formId }))).error).toMatch(/no email or postal address/i)
    expect((await getRequest(vault, formId))?.letter.complaint).toBeUndefined()
  })

  it('is edited, saved and recorded as sent with a due date 30 days on', async () => {
    await redirectOf(prepareComplaintAction({}, about()))
    const fields = { id: letterId, subject: 'My complaint', body: 'In my own words.', today: TODAY, sentDate: TODAY }
    const asLoaded = versionNow(letterId)

    const saved = await saveComplaintAction({}, form(fields))
    expect(saved).toEqual({ saved: true, version: versionNow(letterId) })
    expect(await complaint()).toMatchObject({ subject: 'My complaint', body: 'In my own words.' })
    // The request's own letter is untouched.
    expect((await getRequest(vault, letterId))?.letter.subject).toBe('A subject')

    // A page that read the request before that save can neither save nor send its older wording.
    for (const version of [asLoaded, '']) {
      const older = plainForm({ ...fields, body: 'Older words.', version })
      expect(await saveComplaintAction({}, older)).toEqual({ error: CHANGED_ELSEWHERE, stale: true })
      expect(await markComplaintSentAction({}, older)).toEqual({ error: CHANGED_ELSEWHERE, stale: true })
    }
    expect(await complaint()).toMatchObject({ body: 'In my own words.' })
    expect((await getRequest(vault, letterId))?.complaintSentAt).toBeNull()

    const edited = form(fields)
    expect(await redirectOf(markComplaintSentAction({}, edited))).toBe(`REDIRECT:/requests/${letterId}`)
    expect(await getRequest(vault, letterId)).toMatchObject({
      status: 'sent',
      complaintSentAt: TODAY,
      complaintDueAt: addDays(TODAY, 30),
    })
    expect((await listRequestEvents(vault, letterId)).at(-1)).toMatchObject({ type: 'complaint_sent', occurredAt: TODAY })
    expect(revalidated).toEqual(expect.arrayContaining(['/dashboard', '/requests', `/requests/${letterId}`]))

    expect((await saveComplaintAction({}, form(fields))).error).toMatch(/can no longer be changed/i)
    expect((await markComplaintSentAction({}, form(fields))).error).toMatch(/already been recorded as sent/i)
    expect((await discardComplaintAction({}, about())).error).toMatch(/has not been sent/i)
  })

  it('refuses an empty complaint and a date that breaks the rules', async () => {
    await redirectOf(prepareComplaintAction({}, about()))
    const sent = (fields: Record<string, string>) =>
      markComplaintSentAction({}, form({ id: letterId, subject: 'S', body: 'B', today: TODAY, sentDate: TODAY, ...fields }))

    expect((await sent({ body: ' \n ' })).error).toMatch(/empty/i)
    expect((await sent({ body: '\u200B\uFEFF\u00A0' })).error).toMatch(/empty/i)
    expect(
      (await saveComplaintAction({}, form({ id: letterId, subject: 'S', body: '\u200B\uFEFF\u00A0' }))).error
    ).toMatch(/empty/i)
    expect((await sent({ sentDate: addDays(TODAY, 3) })).error).toMatch(/future/i)
    expect((await sent({ sentDate: '' })).error).toMatch(/enter the date/i)
    expect((await getRequest(vault, letterId))?.complaintSentAt).toBeNull()
  })

  it('refuses a complaint dated before the request was overdue, and names the first day it can have been sent', async () => {
    await redirectOf(prepareComplaintAction({}, about()))
    const sent = (sentDate: string) =>
      markComplaintSentAction({}, form({ id: letterId, subject: 'S', body: 'B', today: TODAY, sentDate }))
    // Sent 40 days ago, due 10 days ago, overdue from 9 days ago.
    const firstDay = addDays(SENT, 31)

    for (const sentDate of [addDays(SENT, -1), SENT, addDays(SENT, 30)]) {
      expect((await sent(sentDate)).error, sentDate).toBe(
        `The complaint cannot have been sent before ${formatLongDate(firstDay)}: until then the organisation still had time to answer your request.`
      )
    }
    expect(await getRequest(vault, letterId)).toMatchObject({ complaintSentAt: null, complaintDueAt: null })

    expect(await redirectOf(sent(firstDay))).toBe(`REDIRECT:/requests/${letterId}`)
    expect(await getRequest(vault, letterId)).toMatchObject({
      complaintSentAt: firstDay,
      complaintDueAt: addDays(firstDay, 30),
    })
  })

  it('refuses a complaint about a refusal dated before that refusal', async () => {
    const refused = addDays(TODAY, -3)
    await recordReplyAction({}, form({ id: letterId, kind: 'refused', date: refused, today: TODAY }))
    await redirectOf(prepareComplaintAction({}, about({ reason: 'They answered a different question.' })))
    const sent = (sentDate: string) =>
      markComplaintSentAction({}, form({ id: letterId, subject: 'S', body: 'B', today: TODAY, sentDate }))

    expect((await sent(addDays(refused, -1))).error).toBe(
      `The complaint cannot have been sent before the refusal it answers (${formatLongDate(refused)}).`
    )
    expect(await redirectOf(sent(refused))).toBe(`REDIRECT:/requests/${letterId}`)
  })

  it('refuses to record a "no response" complaint as sent once a reply has been recorded', async () => {
    await redirectOf(prepareComplaintAction({}, about()))
    await recordReplyAction({}, form({ id: letterId, kind: 'acknowledged', date: TODAY, today: TODAY }))

    const sent = await markComplaintSentAction(
      {},
      form({ id: letterId, subject: 'S', body: 'B', today: TODAY, sentDate: TODAY })
    )
    expect(sent.error).toBe(
      'A reply was recorded after this complaint was written, so what the complaint says about their response is out of date. It cannot be recorded as sent. Discard it and prepare a new one.'
    )
    expect(await getRequest(vault, letterId)).toMatchObject({ complaintSentAt: null, complaintDueAt: null })
    expect((await complaint())?.subject).not.toBe('S')

    // Discarded, a new one is prepared with the reason the reply now calls for.
    expect(await redirectOf(discardComplaintAction({}, about()))).toBe(`REDIRECT:/requests/${letterId}`)
    expect((await prepareComplaintAction({}, about())).error).toMatch(/say why their response does not resolve/i)
    expect(await redirectOf(prepareComplaintAction({}, about({ reason: 'An acknowledgement is not an answer.' })))).toBe(
      `REDIRECT:/requests/${letterId}/complaint`
    )
    expect(await complaint()).toMatchObject({ basis: 'unsatisfactory' })
  })

  it('takes the address the registry gives now when asked, and cannot be sent once the registry gives none', async () => {
    await redirectOf(prepareComplaintAction({}, about()))
    expect((await updateComplaintRecipientAction({}, about())).error).toMatch(/already has the details/i)

    entry('equifax-marketing-au').channels = [{ type: 'email', address: 'newer@example.test' }]
    revalidated.length = 0
    expect(await updateComplaintRecipientAction({}, about())).toEqual({ saved: true })
    expect((await complaint())?.recipient.email).toBe('newer@example.test')
    expect(revalidated).toContain(`/requests/${letterId}/complaint`)

    entry('equifax-marketing-au').channels = [{ type: 'post', address: 'PO Box 1\nSydney NSW 2000' }]
    expect((await updateComplaintRecipientAction({}, about())).error).toMatch(/no checked address/i)
    const sent = await markComplaintSentAction(
      {},
      form({ id: letterId, subject: 'S', body: 'B', today: TODAY, sentDate: TODAY })
    )
    expect(sent.error).toMatch(/no longer gives a checked address for this complaint/i)
    expect((await getRequest(vault, letterId))?.complaintSentAt).toBeNull()

    expect((await updateComplaintRecipientAction({}, about({ id: 'missing' }))).error).toMatch(/no longer exists/i)
    expect((await updateComplaintRecipientAction({}, about({ id: formId }))).error).toMatch(/already been sent, or is no longer there/i)
  })

  it('can be discarded while it has not been sent', async () => {
    expect((await discardComplaintAction({}, about())).error).toMatch(/has not been sent/i)
    await redirectOf(prepareComplaintAction({}, about()))
    expect(await redirectOf(discardComplaintAction({}, about()))).toBe(`REDIRECT:/requests/${letterId}`)
    expect(await complaint()).toBeUndefined()
    expect((await getRequest(vault, letterId))?.status).toBe('sent')
  })
})

describe('the complaint to the regulator', () => {
  /** Request sent 80 days ago; complaint sent 31 days ago, so its answer is one day late. */
  const SENT = addDays(TODAY, -80)
  const COMPLAINED = addDays(TODAY, -31)
  const about = (fields: Record<string, string> = {}) => form({ id: letterId, today: TODAY, date: TODAY, ...fields })

  async function complain(sentDate: string): Promise<void> {
    await redirectOf(markSentAction({}, wording({ sentDate: SENT, body: SIGNED })))
    await redirectOf(prepareComplaintAction({}, form({ id: letterId, today: TODAY })))
    await redirectOf(
      markComplaintSentAction({}, form({ id: letterId, subject: 'S', body: 'B', today: TODAY, sentDate }))
    )
    revalidated.length = 0
  }

  it('is recorded as lodged once the complaint is overdue: the request is then escalated', async () => {
    await complain(COMPLAINED)
    expect(await redirectOf(markLodgedAction({}, about()))).toBe(`REDIRECT:/requests/${letterId}`)
    expect((await getRequest(vault, letterId))?.status).toBe('escalated')
    expect((await listRequestEvents(vault, letterId)).at(-1)).toMatchObject({ type: 'escalated', occurredAt: TODAY })
    expect(revalidated).toEqual(expect.arrayContaining(['/dashboard', `/requests/${letterId}`]))
  })

  it('is refused before the complaint is overdue', async () => {
    await complain(addDays(TODAY, -30))
    expect((await markLodgedAction({}, about())).error).toMatch(/only once your complaint to the organisation has been sent/i)
    expect((await saveOutcomeAction({}, about({ outcome: 'Mine.' }))).error).toMatch(/only once your complaint/i)
    const request = await getRequest(vault, letterId)
    expect(request?.status).toBe('sent')
    expect(request?.letter).not.toHaveProperty('regulatorOutcome')
  })

  it('is ready at once when the organisation refuses the complaint', async () => {
    await complain(addDays(TODAY, -5))
    await recordReplyAction({}, form({ id: letterId, kind: 'refused', date: TODAY, today: TODAY }))
    expect(await redirectOf(markLodgedAction({}, about()))).toBe(`REDIRECT:/requests/${letterId}`)
    expect((await getRequest(vault, letterId))?.status).toBe('escalated')
  })

  it('does not take a lodging date before the refusal of the complaint', async () => {
    await complain(addDays(TODAY, -5))
    const refused = addDays(TODAY, -2)
    await recordReplyAction({}, form({ id: letterId, kind: 'refused', date: refused, today: TODAY }))

    expect((await markLodgedAction({}, about({ date: addDays(refused, -1) }))).error).toBe(
      `The date cannot be before the latest thing already recorded on this request (${formatLongDate(refused)}). The same day is fine.`
    )
    expect((await getRequest(vault, letterId))?.status).toBe('refused')
    expect(await redirectOf(markLodgedAction({}, about({ date: refused })))).toBe(`REDIRECT:/requests/${letterId}`)
  })

  it('is not opened by a refusal dated before the complaint: the date is refused and nothing can be lodged', async () => {
    const complained = addDays(TODAY, -5)
    await complain(complained)

    const early = await recordReplyAction(
      {},
      form({ id: letterId, kind: 'refused', date: addDays(complained, -1), today: TODAY })
    )
    expect(early.error).toMatch(/cannot be before the latest thing already recorded/i)
    expect((await getRequest(vault, letterId))?.status).toBe('sent')
    expect((await markLodgedAction({}, about())).error).toMatch(/only once your complaint to the organisation has been sent/i)
  })

  it('keeps the outcome the person wants, within a limit', async () => {
    await complain(COMPLAINED)
    expect(await saveOutcomeAction({}, about({ outcome: 'An apology, in writing.' }))).toEqual({ saved: true })
    expect((await getRequest(vault, letterId))?.letter.regulatorOutcome).toBe('An apology, in writing.')
    expect((await saveOutcomeAction({}, about({ outcome: 'x'.repeat(2001) }))).error).toMatch(/2,000 characters/)
    expect(revalidated).toContain(`/requests/${letterId}/regulator`)
  })

  it('refuses a date that cannot be right, a request that is not there and a device date that is off', async () => {
    await complain(COMPLAINED)
    expect((await markLodgedAction({}, about({ date: addDays(TODAY, 3) }))).error).toMatch(/future/i)
    expect((await markLodgedAction({}, about({ date: addDays(COMPLAINED, -1) }))).error).toMatch(/before you sent your complaint/i)
    expect((await markLodgedAction({}, about({ date: '' }))).error).toMatch(/enter the date/i)
    expect((await markLodgedAction({}, about({ id: 'missing' }))).error).toMatch(/no longer exists/i)
    expect((await markLodgedAction({}, about({ today: '' }))).error).toMatch(/date on this device/i)
    expect((await getRequest(vault, letterId))?.status).toBe('sent')
  })
})

describe('the reminder to check a broker again', () => {
  /** The letter recorded as sent 20 days before the broker said it was done, `daysAgo` days ago. */
  async function done(daysAgo: number): Promise<void> {
    await markSentAction({}, wording({ body: SIGNED, sentDate: addDays(TODAY, -daysAgo - 20) })).catch(() => {})
    expect(
      await recordReplyAction({}, form({ id: letterId, kind: 'completed', date: addDays(TODAY, -daysAgo), today: TODAY }))
    ).toEqual({ saved: true })
    revalidated.length = 0
  }
  const eventTypes = async () => (await listRequestEvents(vault, letterId)).map((event) => event.type)

  it('prepares a new request from a request done 181 days ago, opens it, and links the two', async () => {
    await done(181)
    const to = await redirectOf(prepareAgainAction({}, form({ id: letterId, today: TODAY })))
    expect(to).toMatch(/^REDIRECT:\/requests\/[0-9a-f-]{36}$/)
    const fresh = await getRequest(vault, to.replace('REDIRECT:/requests/', ''))
    expect(fresh).toMatchObject({ status: 'draft', brokerSlug: 'equifax-marketing-au', kind: 'stop_marketing', channel: 'email', parentRequestId: letterId })
    expect(await eventTypes()).toEqual(['created', 'sent', 'completed', 'recheck_prepared'])
    expect(revalidated).toContain('/dashboard')

    // The reminder has been answered: a second press, from a page still showing it, makes nothing more.
    expect(await prepareAgainAction({}, form({ id: letterId, today: TODAY }))).toEqual({
      error: 'There is no reminder to answer on this request any more. Reload the page to see where this request stands now.',
    })
    expect(listRequestSummaries(vault)).toHaveLength(3)
  })

  it('records "Not needed" and the reminder does not return', async () => {
    await done(181)
    expect(await dismissRecheckAction({}, form({ id: letterId, today: TODAY }))).toEqual({ saved: true })
    expect(await eventTypes()).toEqual(['created', 'sent', 'completed', 'recheck_dismissed'])
    expect(revalidated).toEqual(expect.arrayContaining([`/requests/${letterId}`, '/dashboard']))

    for (const action of [dismissRecheckAction, prepareAgainAction]) {
      expect(await action({}, form({ id: letterId, today: TODAY }))).toMatchObject({
        error: expect.stringMatching(/^There is no reminder to answer/),
      })
    }
    expect(await eventTypes()).toHaveLength(4)
  })

  it('does neither for a request done 179 days ago', async () => {
    await done(179)
    for (const action of [dismissRecheckAction, prepareAgainAction]) {
      expect(await action({}, form({ id: letterId, today: TODAY }))).toMatchObject({
        error: expect.stringMatching(/^There is no reminder to answer/),
      })
    }
    expect(await eventTypes()).toEqual(['created', 'sent', 'completed'])
    expect(revalidated).toEqual([])
  })

  it('says so, and offers the prepare form, when the entry no longer gives that channel', async () => {
    await done(181)
    const equifax = entry('equifax-marketing-au')
    if (equifax.verification.status !== 'verified') throw new Error('Equifax is a verified entry')
    // The email address has gone from the entry; its other channels are still there.
    Object.assign(equifax, { channels: [{ type: 'post', address: 'Equifax\nGPO Box 1\nSydney NSW 2001' }] })

    expect(await prepareAgainAction({}, form({ id: letterId, today: TODAY }))).toEqual({
      error:
        'The registry no longer offers this kind of request to this broker the way the earlier one went, so this app has not written a new one. You can prepare one yourself, and choose what it asks for and how it goes.',
      prepareHref: '/brokers/equifax-marketing-au/prepare',
    })
    expect(listRequestSummaries(vault)).toHaveLength(2)
    expect(await eventTypes()).toEqual(['created', 'sent', 'completed'])
  })

  it('refuses a device date that is far from the server’s, an unknown request, and a caller with no session', async () => {
    await done(181)
    for (const action of [dismissRecheckAction, prepareAgainAction]) {
      expect(await action({}, form({ id: letterId, today: addDays(TODAY, 400) }))).toMatchObject({ error: expect.stringMatching(/date/i) })
      expect(await action({}, form({ id: 'no-such-request', today: TODAY }))).toEqual({ error: 'That request no longer exists.' })
      expect(await action({}, plainForm({ today: TODAY }))).toEqual({ error: 'That request no longer exists.' })
    }
    jar.clear()
    for (const action of [dismissRecheckAction, prepareAgainAction]) {
      expect(await action({}, form({ id: letterId, today: TODAY }))).toMatchObject({ error: expect.stringMatching(/locked/i) })
    }
    expect(await eventTypes()).toEqual(['created', 'sent', 'completed'])
  })
})
