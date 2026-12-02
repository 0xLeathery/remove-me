/**
 * "Check again later": the reminder on a request that is done, "Not
 * needed", and the new request prepared from it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/lib/dates'
import { getDb } from '@/lib/db'
import {
  FULL_PROFILE,
  SECOND_PROFILE,
  actingAs,
  createTestVault,
  vault,
  type TestVault,
} from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails, replaceEmails, replacePhones } from '@/lib/db/repositories/identifiers'
import { createProfile, updateProfileJurisdiction } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import {
  changeRequest,
  discardDraft,
  getRequest,
  listFollowUps,
  listRequestSummaries,
  type RequestRecord,
} from '@/lib/db/repositories/requests'
import type { ProfileVault } from '@/lib/profile/scope'
import { getRegistry, getRulePack, isVerified } from '@/lib/registry'
import { FIXTURE_BROKER, useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import { markSent, prepareRequest, type PrepareInput } from '../prepare'
import { contactEmailSince, dismissRecheck, prepareAgain, recheckDaysFor, withRecheck } from '../recheck'
import { recordReply } from '../replies'

let test: TestVault
let fixture: FixtureRegistry

const TODAY = '2026-12-01'
const clock = { today: TODAY, serverToday: TODAY }
const EQUIFAX = 'equifax-marketing-au'
const ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'
const PHONE = '+61 491 570 156'

beforeEach(async () => {
  test = await createTestVault()
  fixture = useFixtureRegistry()
  await createProfile(vault, FULL_PROFILE)
})

afterEach(() => {
  fixture.cleanup()
  test.cleanup()
})

/** The IDs of the persona's address and phone: the details chosen for the requests below. */
async function chosen(scope: ProfileVault = vault): Promise<string[]> {
  const details = await listProfileDetails(scope, scope.profileId)
  return [...details.addresses, ...details.phones].map((detail) => detail.id)
}

/**
 * A request recorded as sent 20 days before it was recorded as done,
 * `doneDaysAgo` days ago.
 */
async function done(
  doneDaysAgo: number,
  overrides: Partial<PrepareInput> & { body?: (body: string) => string } = {},
  scope: ProfileVault = vault
): Promise<RequestRecord> {
  const { body, ...input } = overrides
  const result = await prepareRequest(scope, {
    brokerSlug: EQUIFAX,
    kind: 'stop_marketing',
    channel: 'email',
    identifierIds: await chosen(scope),
    today: addDays(TODAY, -doneDaysAgo - 20),
    ...input,
  })
  if (!result.ok) throw new Error(result.reason)
  const draft = (await getRequest(scope, result.id))!
  const sent = await markSent(
    scope,
    result.id,
    {
      sentDate: addDays(TODAY, -doneDaysAgo - 20),
      ...(draft.channel === 'web_form' ? {} : { subject: draft.letter.subject, body: (body ?? ((text) => text))(draft.letter.body) }),
    },
    clock
  )
  if (!sent.ok) throw new Error(sent.reason)
  const reply = await recordReply(scope, result.id, { kind: 'completed', date: addDays(TODAY, -doneDaysAgo) }, clock)
  if (!reply.ok) throw new Error(reply.reason)
  return (await getRequest(scope, result.id))!
}

const eventTypes = async (id: string, scope: ProfileVault = vault) =>
  (await listRequestEvents(scope, id)).map((event) => event.type)

describe('the days to wait, and the day it gives', () => {
  it('takes 180 days from the Australian rule pack, which says it is the app’s own choice', async () => {
    expect(getRulePack('AU')?.recheck_days).toBe(180)
    expect(await recheckDaysFor(vault)).toBe(180)
  })

  it('has none for someone who lives where the app has no rules', async () => {
    updateProfileJurisdiction(vault.profileId, 'NZ')
    expect(await recheckDaysFor(vault)).toBeNull()
  })

  it('gives each done request of a list its day, and no day to the others', async () => {
    const old = await done(181)
    const recent = await done(179, { brokerSlug: 'quantium-au' })
    const open = await prepareRequest(vault, { brokerSlug: 'cotality-au', kind: 'stop_marketing', channel: 'email', today: TODAY })
    if (!open.ok) throw new Error(open.reason)

    const listed = withRecheck(listRequestSummaries(vault), 180)
    const day = (id: string) => listed.find((request) => request.id === id)?.recheckAt
    expect(day(old.id)).toBe(addDays(TODAY, -1))
    expect(day(recent.id)).toBe(addDays(TODAY, 1))
    expect(day(open.id)).toBeNull()
    // Under rules with no number of days: no reminder for anything.
    expect(withRecheck(listRequestSummaries(vault), null).every((request) => request.recheckAt === null)).toBe(true)
  })
})

describe('dismissRecheck ("Not needed")', () => {
  it('records it as an event on the request, and the reminder does not return', async () => {
    const request = await done(181)
    expect(withRecheck(listRequestSummaries(vault), 180)[0].recheckAt).toBe(addDays(TODAY, -1))

    expect(await dismissRecheck(vault, request.id, clock)).toEqual({ ok: true })

    expect(await eventTypes(request.id)).toEqual(['created', 'sent', 'completed', 'recheck_dismissed'])
    const [event] = (await listRequestEvents(vault, request.id)).slice(-1)
    expect(event.occurredAt).toBe(TODAY)
    // The request itself stays done, and has no day to check again any more: not now and not later.
    expect((await getRequest(vault, request.id))?.status).toBe('completed')
    expect(withRecheck(listRequestSummaries(vault), 180)[0].recheckAt).toBeNull()
    // Asked again (a second tab): there is no reminder to answer.
    expect(await dismissRecheck(vault, request.id, clock)).toEqual({ ok: false, reason: 'not_due' })
    expect(await eventTypes(request.id)).toHaveLength(4)
  })

  it('is refused before the day has passed, on a request that is not done, and for no request', async () => {
    const early = await done(180)
    expect(await dismissRecheck(vault, early.id, clock)).toEqual({ ok: false, reason: 'not_due' })
    expect(await eventTypes(early.id)).toEqual(['created', 'sent', 'completed'])

    const open = await prepareRequest(vault, { brokerSlug: 'quantium-au', kind: 'stop_marketing', channel: 'email', today: TODAY })
    if (!open.ok) throw new Error(open.reason)
    expect(await dismissRecheck(vault, open.id, clock)).toEqual({ ok: false, reason: 'not_due' })
    expect(await dismissRecheck(vault, 'no-such-request', clock)).toEqual({ ok: false, reason: 'not_found' })
  })

  it('answers the reminder once when it is pressed twice at the same moment', async () => {
    const request = await done(181)
    const results = await Promise.all([dismissRecheck(vault, request.id, clock), dismissRecheck(vault, request.id, clock)])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect((await eventTypes(request.id)).filter((type) => type === 'recheck_dismissed')).toHaveLength(1)
  })
})

describe('prepareAgain ("Prepare a new request")', () => {
  it('makes a normal draft for the same broker, kind and channel, linked to the old request, and the reminder goes', async () => {
    const old = await done(181)

    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    const fresh = (await getRequest(vault, result.id))!

    expect(fresh).toMatchObject({
      status: 'draft',
      brokerSlug: EQUIFAX,
      kind: 'stop_marketing',
      channel: 'email',
      parentRequestId: old.id,
      templateId: old.templateId,
    })
    expect(fresh.id).not.toBe(old.id)
    expect(fresh.refToken).not.toBe(old.refToken)
    // A letter like any other: today's date, its own reference, the same details as the old one carried.
    expect(fresh.letter.body).toContain('1 December 2026')
    expect(fresh.letter.body).toContain(fresh.refToken)
    expect(fresh.letter.body).not.toContain(old.refToken)
    expect(fresh.letter.disclosed).toEqual(old.letter.disclosed)
    expect(fresh.letter.recipient).toEqual(old.letter.recipient)

    // Each timeline says so, and each request knows the other.
    expect(await eventTypes(old.id)).toEqual(['created', 'sent', 'completed', 'recheck_prepared'])
    expect(await eventTypes(fresh.id)).toEqual(['created'])
    expect(listFollowUps(vault, old.id)).toEqual([{ id: fresh.id, refToken: fresh.refToken }])
    expect((await getRequest(vault, old.id))?.parentRequestId).toBeNull()

    // The old request is still done, and has no reminder any more.
    const listed = withRecheck(listRequestSummaries(vault), 180)
    expect(listed.find((request) => request.id === old.id)).toMatchObject({ status: 'completed', recheckAt: null })
    expect(await prepareAgain(vault, old.id, clock)).toEqual({ ok: false, reason: 'not_due' })
    expect(await dismissRecheck(vault, old.id, clock)).toEqual({ ok: false, reason: 'not_due' })
  })

  it('does not bring back a detail the person took out of the old letter by hand', async () => {
    // The address was chosen for the old request, then taken out of its text before it was sent.
    const old = await done(181, { body: (body) => body.replace(`Address: ${ADDRESS}\n`, '') })
    expect(old.letter.identifierIds).toHaveLength(3)
    expect(old.letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Phone'])

    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    const fresh = (await getRequest(vault, result.id))!

    expect(fresh.letter.disclosed).toEqual(old.letter.disclosed)
    expect(fresh.letter.body).toContain(PHONE)
    expect(fresh.letter.body).not.toContain('Banksia')
    expect(fresh.letter.identifierIds).toHaveLength(2)
  })

  it('leaves out a detail that is no longer on the profile as the old letter gave it', async () => {
    const old = await done(181)
    // The phone number was changed since: the old letter's number is not one the profile gives now.
    await replacePhones(vault, vault.profileId, [{ number: '+61491570199' }])

    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    const fresh = (await getRequest(vault, result.id))!
    expect(fresh.letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Address'])
    expect(fresh.letter.body).not.toContain('491 570')
  })

  it('writes the new request for an old one whose letter spelled the name another way: the name is on its record', async () => {
    const old = await done(181, { body: (body) => body.replaceAll('Zebediah Quartermaine', 'Z. Q.') })
    expect(old.letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Phone', 'Address'])

    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    const fresh = (await getRequest(vault, result.id))!
    expect(fresh.letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Phone', 'Address'])
    expect(await eventTypes(old.id)).toEqual(['created', 'sent', 'completed', 'recheck_prepared'])
  })

  it('writes the new request for a record that an earlier version kept without the name or the contact email', async () => {
    // Before the name and the contact email were always kept, a letter edited by hand could be recorded without them.
    const old = await done(181)
    const withoutSender = old.letter.disclosed!.filter((detail) => detail.label !== 'Name' && detail.label !== 'Email')
    expect(await changeRequest(vault, old, { letter: { ...old.letter, disclosed: withoutSender } })).toBe(true)

    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    const fresh = (await getRequest(vault, result.id))!
    // The new request gives both, as every request does, and the other details the old one carried.
    expect(fresh.letter.disclosed?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Phone', 'Address'])
  })

  it('says so, and makes nothing, when the entry no longer offers that kind or that channel', async () => {
    const old = await done(181, { brokerSlug: FIXTURE_BROKER.slug, kind: 'access', channel: 'post' })
    const entry = getRegistry().brokers.find((broker) => broker.slug === FIXTURE_BROKER.slug)!
    if (!isVerified(entry)) throw new Error('The fixture is a verified entry')

    // The postal address has gone from the entry.
    const channels = entry.channels
    entry.channels = channels.filter((channel) => channel.type !== 'post')
    expect(await prepareAgain(vault, old.id, clock)).toEqual({ ok: false, reason: 'not_offered', brokerSlug: FIXTURE_BROKER.slug })
    entry.channels = channels

    // The entry no longer takes that kind of request.
    const honours = entry.honours
    entry.honours = honours.filter((kind) => kind !== 'access')
    expect(await prepareAgain(vault, old.id, clock)).toEqual({ ok: false, reason: 'not_offered', brokerSlug: FIXTURE_BROKER.slug })
    entry.honours = honours

    // The broker has left the registry: there is no prepare form to offer either.
    getRegistry().brokers.splice(getRegistry().brokers.indexOf(entry), 1)
    expect(await prepareAgain(vault, old.id, clock)).toEqual({ ok: false, reason: 'not_offered', brokerSlug: null })

    expect(listRequestSummaries(vault)).toHaveLength(1)
    expect(await eventTypes(old.id)).toEqual(['created', 'sent', 'completed'])
  })

  it('prepares a web-form request again as a web-form request, with the details the old one was submitted with', async () => {
    const old = await done(181, { brokerSlug: 'experian-au', channel: 'web_form' })
    expect(old.channel).toBe('web_form')

    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    const fresh = (await getRequest(vault, result.id))!
    expect(fresh).toMatchObject({ status: 'draft', channel: 'web_form', parentRequestId: old.id })
    expect([...fresh.letter.identifierIds].sort()).toEqual([...old.letter.identifierIds].sort())
  })

  it('carries a correction’s text over', async () => {
    const correction = 'You list my street number as 21. It should say 12.'
    const old = await done(181, { brokerSlug: FIXTURE_BROKER.slug, kind: 'correction', channel: 'email', correction })

    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    expect((await getRequest(vault, result.id))?.letter).toMatchObject({ correction })
  })

  it('uses the open draft for that broker and kind when there is one, and still answers the reminder', async () => {
    const old = await done(181)
    const open = await prepareRequest(vault, { brokerSlug: EQUIFAX, kind: 'stop_marketing', channel: 'email', today: TODAY })
    if (!open.ok) throw new Error(open.reason)

    expect(await prepareAgain(vault, old.id, clock)).toEqual({ ok: true, id: open.id })
    expect(listRequestSummaries(vault)).toHaveLength(2)
    // That draft was not made from the reminder, so it is not linked; the reminder is answered all the same.
    expect((await getRequest(vault, open.id))?.parentRequestId).toBeNull()
    expect(await eventTypes(old.id)).toEqual(['created', 'sent', 'completed', 'recheck_prepared'])
  })

  it('is refused before the day has passed, after "Not needed", and for no request', async () => {
    const early = await done(180)
    expect(await prepareAgain(vault, early.id, clock)).toEqual({ ok: false, reason: 'not_due' })

    const dismissed = await done(200, { brokerSlug: 'quantium-au' })
    await dismissRecheck(vault, dismissed.id, clock)
    expect(await prepareAgain(vault, dismissed.id, clock)).toEqual({ ok: false, reason: 'not_due' })

    expect(await prepareAgain(vault, 'no-such-request', clock)).toEqual({ ok: false, reason: 'not_found' })
    expect(listRequestSummaries(vault)).toHaveLength(2)
  })

  it('makes one new request when it is pressed twice at the same moment', async () => {
    const old = await done(181)
    const results = await Promise.all([prepareAgain(vault, old.id, clock), prepareAgain(vault, old.id, clock)])
    const made = results.flatMap((result) => (result.ok ? [result.id] : []))
    expect(new Set(made).size).toBe(1)
    expect(listRequestSummaries(vault)).toHaveLength(2)
    expect((await eventTypes(old.id)).filter((type) => type === 'recheck_prepared')).toHaveLength(1)
  })

  it('says when the new request gives another contact email than the old one gave', async () => {
    const old = await done(181)
    const earlier = old.letter.disclosed!.find((detail) => detail.label === 'Email')!.value
    expect(earlier).toBe('zeb.quartermaine@example.test')

    // The person has another mailbox now. The old address stays on the profile as an ordinary email.
    await replaceEmails(vault, vault.profileId, [
      { address: 'zq.new@example.test', isContact: true },
      { address: earlier, isContact: false },
    ])
    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    const fresh = (await getRequest(vault, result.id))!
    // The new letter is written from the mailbox they have now, as every request is.
    expect(fresh.letter.body).toContain('zq.new@example.test')

    expect(await contactEmailSince(vault, fresh)).toEqual({ earlier, now: 'zq.new@example.test' })
    // The old request has nothing before it, and says nothing.
    expect(await contactEmailSince(vault, (await getRequest(vault, old.id))!)).toBeNull()
  })

  it('says nothing about the contact email when it is the one the old request gave, however it was typed', async () => {
    const old = await done(181)
    await replaceEmails(vault, vault.profileId, [{ address: 'Zeb.Quartermaine@Example.TEST', isContact: true }])
    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    expect(await contactEmailSince(vault, (await getRequest(vault, result.id))!)).toBeNull()
  })

  it('says nothing about the contact email for an old request that kept no record of one', async () => {
    const old = await done(181)
    await changeRequest(vault, old, { letter: { ...old.letter, disclosed: undefined } })
    await replaceEmails(vault, vault.profileId, [{ address: 'zq.new@example.test', isContact: true }])
    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    expect(await contactEmailSince(vault, (await getRequest(vault, result.id))!)).toBeNull()
  })

  it('tells the same of a web-form request, from what its guide shows now', async () => {
    const old = await done(181, { brokerSlug: 'experian-au', channel: 'web_form' })
    await replaceEmails(vault, vault.profileId, [{ address: 'zq.new@example.test', isContact: true }])
    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)
    expect(await contactEmailSince(vault, (await getRequest(vault, result.id))!)).toEqual({
      earlier: 'zeb.quartermaine@example.test',
      now: 'zq.new@example.test',
    })
  })

  it('keeps the reminder answered when the new draft is discarded', async () => {
    const old = await done(181)
    const result = await prepareAgain(vault, old.id, clock)
    if (!result.ok) throw new Error(result.reason)

    expect(discardDraft(vault, result.id)).toBe(true)
    expect(listFollowUps(vault, old.id)).toEqual([])
    expect(withRecheck(listRequestSummaries(vault), 180)[0]).toMatchObject({ id: old.id, recheckAt: null })
  })

  it('removes a person whose requests follow one another', async () => {
    // The link between an old request and its new one must not stand in the way of removing them both.
    const second = actingAs(await createProfile(vault, SECOND_PROFILE, { after: 1 }))
    const old = await done(181, { identifierIds: [] }, second)
    const result = await prepareAgain(second, old.id, clock)
    if (!result.ok) throw new Error(result.reason)

    const { removeProfile } = await import('@/lib/db/repositories/profiles')
    expect(removeProfile(second)).toBe('removed')
    expect(getDb().all('SELECT id FROM requests WHERE profile_id = ?', second.profileId)).toEqual([])
  })

  it('is one person’s: another person of the vault cannot answer or use the reminder', async () => {
    const old = await done(181)
    const second = actingAs(await createProfile(vault, SECOND_PROFILE, { after: 1 }))

    expect(await prepareAgain(second, old.id, clock)).toEqual({ ok: false, reason: 'not_found' })
    expect(await dismissRecheck(second, old.id, clock)).toEqual({ ok: false, reason: 'not_found' })
    expect(listFollowUps(second, old.id)).toEqual([])
    expect(listRequestSummaries(second)).toEqual([])
    expect(await eventTypes(old.id)).toEqual(['created', 'sent', 'completed'])
  })
})
