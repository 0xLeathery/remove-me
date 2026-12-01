import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MINIMAL_PROFILE, createTestVault, vault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { getRequest, type RequestRecord } from '@/lib/db/repositories/requests'
import { getBroker, getRegistry, type BrokerEntry } from '@/lib/registry'
import { FIXTURE_BROKER, useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import { markSent, prepareRequest } from '../prepare'
import { checkRecipient, updateRecipient } from '../recipient'

let test: TestVault
let fixture: FixtureRegistry

const TODAY = '2026-12-01'
const NEW_EMAIL = 'requests@example.test'
const NEW_ADDRESS = 'Example Data Pty Ltd\nPO Box 7\nSydney NSW 2000'
const NEW_FORM = 'https://example.test/privacy/requests'

beforeEach(async () => {
  test = await createTestVault()
  fixture = useFixtureRegistry()
  await createProfile(vault, MINIMAL_PROFILE)
})

afterEach(() => {
  fixture.cleanup()
  test.cleanup()
})

async function draft(channel: 'email' | 'post' | 'web_form'): Promise<RequestRecord> {
  const result = await prepareRequest(vault, { brokerSlug: FIXTURE_BROKER.slug, kind: 'access', channel, today: TODAY })
  if (!result.ok) throw new Error(result.reason)
  return (await getRequest(vault, result.id))!
}

/** The made-up broker's entry as the app holds it in memory, to change the way an edited file would. */
function entry(): BrokerEntry {
  return getRegistry().brokers.find((broker) => broker.slug === FIXTURE_BROKER.slug)!
}

function moveChannels(): void {
  entry().channels = [
    { type: 'email', address: NEW_EMAIL },
    { type: 'post', address: NEW_ADDRESS },
    { type: 'web_form', url: NEW_FORM },
  ]
}

describe('checkRecipient', () => {
  it('finds nothing to say while the draft goes where the entry says', async () => {
    for (const channel of ['email', 'post', 'web_form'] as const) {
      const request = await draft(channel)
      expect(checkRecipient(request, getBroker(FIXTURE_BROKER.slug)), channel).toEqual({ state: 'current' })
      // One open draft per broker and kind: clear it for the next channel.
      await markSent(vault, request.id, { sentDate: TODAY }, { today: TODAY, serverToday: TODAY })
    }
  })

  it('gives both values when the entry\'s email address has changed', async () => {
    const request = await draft('email')
    moveChannels()
    expect(checkRecipient(request, getBroker(FIXTURE_BROKER.slug))).toEqual({
      state: 'changed',
      what: 'email address',
      stored: FIXTURE_BROKER.email,
      current: NEW_EMAIL,
    })
  })

  it('gives both values when the postal address or the form link has changed', async () => {
    const post = await draft('post')
    await markSent(vault, post.id, { sentDate: TODAY }, { today: TODAY, serverToday: TODAY })
    const form = await draft('web_form')
    moveChannels()

    expect(checkRecipient(post, getBroker(FIXTURE_BROKER.slug))).toEqual({
      state: 'changed',
      what: 'postal address',
      stored: FIXTURE_BROKER.postalAddress,
      current: NEW_ADDRESS,
    })
    expect(checkRecipient(form, getBroker(FIXTURE_BROKER.slug))).toEqual({
      state: 'changed',
      what: 'form link',
      stored: FIXTURE_BROKER.formUrl,
      current: NEW_FORM,
    })
  })

  it('does not call a postal address changed for a difference in spacing alone', async () => {
    const request = await draft('post')
    entry().channels = entry().channels.map((channel) =>
      channel.type === 'post' ? { ...channel, address: `  ${FIXTURE_BROKER.postalAddress.replace(/\n/g, '  \n')}\n` } : channel
    )
    expect(checkRecipient(request, getBroker(FIXTURE_BROKER.slug))).toEqual({ state: 'current' })
  })

  it('says the draft cannot go when the broker has left the registry or is no longer verified', async () => {
    const request = await draft('email')
    expect(checkRecipient(request, null)).toEqual({ state: 'unavailable', reason: 'removed' })

    entry().verification = { status: 'unverified', origin: 'A test' }
    expect(checkRecipient(request, getBroker(FIXTURE_BROKER.slug))).toEqual({
      state: 'unavailable',
      reason: 'unverified',
    })
  })

  it('says the draft cannot go when the entry no longer gives its channel at all', async () => {
    const request = await draft('email')
    entry().channels = entry().channels.filter((channel) => channel.type !== 'email')
    expect(checkRecipient(request, getBroker(FIXTURE_BROKER.slug))).toEqual({
      state: 'unavailable',
      reason: 'channel_gone',
    })
  })
})

describe('updateRecipient', () => {
  it('puts the entry\'s current email address on the draft', async () => {
    const request = await draft('email')
    moveChannels()
    expect(await updateRecipient(vault, request.id)).toEqual({ ok: true, letterUpdated: true })

    const updated = (await getRequest(vault, request.id))!
    expect(updated.letter.recipient).toEqual({ name: FIXTURE_BROKER.legalName, email: NEW_EMAIL })
    expect(updated.letter.body).toBe(request.letter.body)
    expect(checkRecipient(updated, getBroker(FIXTURE_BROKER.slug))).toEqual({ state: 'current' })
  })

  it('rewrites the address at the top of a letter for the post, in the body and in the template\'s copy', async () => {
    const request = await draft('post')
    expect(request.letter.body).toContain('Privacy Officer\nExample Data Pty Ltd\n1 Example Road\nLondon EC1A 1AA\nUnited Kingdom\n\nDear')
    moveChannels()
    expect(await updateRecipient(vault, request.id)).toEqual({ ok: true, letterUpdated: true })

    const updated = (await getRequest(vault, request.id))!
    expect(updated.letter.recipient.postalAddress).toBe(NEW_ADDRESS)
    expect(updated.letter.body).toContain('Privacy Officer\nExample Data Pty Ltd\nPO Box 7\nSydney NSW 2000\n\nDear')
    expect(updated.letter.body).not.toContain('London')
    // Still the template's own wording: the notice above the letter does not change.
    expect(updated.letter.templateBody).toBe(updated.letter.body)
  })

  it('leaves an edited letter alone and says the address in it is still the old one', async () => {
    const request = await draft('post')
    const { saveDraftLetter } = await import('@/lib/db/repositories/requests')
    await saveDraftLetter(vault, request.id, { subject: 'Mine', body: 'To whom it may concern, at your London office.' })
    moveChannels()

    expect(await updateRecipient(vault, request.id)).toEqual({ ok: true, letterUpdated: false })
    const updated = (await getRequest(vault, request.id))!
    expect(updated.letter.recipient.postalAddress).toBe(NEW_ADDRESS)
    expect(updated.letter.body).toBe('To whom it may concern, at your London office.')
  })

  it('records the current form link on a web-form draft', async () => {
    const request = await draft('web_form')
    moveChannels()
    expect(await updateRecipient(vault, request.id)).toEqual({ ok: true, letterUpdated: true })
    expect((await getRequest(vault, request.id))?.letter.recipient.formUrl).toBe(NEW_FORM)
  })

  it('changes nothing when there is nothing newer, the broker is gone, or the request was sent', async () => {
    const request = await draft('email')
    expect(await updateRecipient(vault, request.id)).toEqual({ ok: false, reason: 'nothing_to_update' })
    expect(await updateRecipient(vault, 'missing')).toEqual({ ok: false, reason: 'not_found' })

    await markSent(vault, request.id, { sentDate: TODAY }, { today: TODAY, serverToday: TODAY })
    moveChannels()
    expect(await updateRecipient(vault, request.id)).toEqual({ ok: false, reason: 'not_draft' })
    expect((await getRequest(vault, request.id))?.letter.recipient.email).toBe(FIXTURE_BROKER.email)

    const other = await draft('email')
    entry().verification = { status: 'unverified', origin: 'A test' }
    expect(await updateRecipient(vault, other.id)).toEqual({ ok: false, reason: 'unavailable' })
  })
})
