/**
 * Two people in one vault: nothing one of them does reaches the other's rows.
 *
 * Zebediah is the first profile and has a full set of requests. Marigold is
 * the second and is the active person of the session. Every server action,
 * and every repository function that reads or writes a request or its
 * history, is then called for Marigold with **Zebediah's** request IDs,
 * identifier IDs and one-off action. None may read anything of his, and
 * none may change a row of his.
 *
 * A new server action must be added to one of the three lists below, and a
 * new export of the two repositories to `REPOSITORY` or `NOT_PER_PERSON`:
 * the tests under "the lists above" fail until they are.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import * as appActions from '@/app/(app)/actions'
import * as brokerActions from '@/app/(app)/brokers/actions'
import * as onboardingActions from '@/app/(app)/onboarding/actions'
import * as otherActions from '@/app/(app)/other-actions/actions'
import * as peopleActions from '@/app/(app)/people/actions'
import * as profileActions from '@/app/(app)/profile/actions'
import * as requestActions from '@/app/(app)/requests/actions'
import * as settingsActions from '@/app/(app)/settings/actions'
import * as setupActions from '@/app/setup/actions'
import * as unlockActions from '@/app/unlock/actions'
import { addDays, todayIso } from '@/lib/dates'
import { closeDb, getDb } from '@/lib/db'
import {
  FULL_PROFILE,
  PERSONA,
  PERSONA_SECRETS,
  SECOND_PERSONA,
  SECOND_PROFILE,
  actingAs,
  unscoped,
} from '@/lib/db/repositories/__tests__/helpers'
import {
  getContactMailbox,
  getIdentifiersByIds,
  listIdentifiers,
  replaceEmails,
} from '@/lib/db/repositories/identifiers'
import { getDoneActions, setActionDone } from '@/lib/db/repositories/one-off-actions'
import { createProfile, updateProfileName, type Profile } from '@/lib/db/repositories/profiles'
import * as eventsRepository from '@/lib/db/repositories/request-events'
import * as requestsRepository from '@/lib/db/repositories/requests'
import { listOneOffActions } from '@/lib/one-off-actions'
import { getActiveProfile } from '@/lib/profile/guard'
import type { ProfileVault } from '@/lib/profile/scope'
import { listBrokers } from '@/lib/registry'
import { markComplaintSent, prepareComplaint } from '@/lib/requests/complaint'
import { markSent, prepareRequest } from '@/lib/requests/prepare'
import { recordReply } from '@/lib/requests/replies'
import { prepareAgain } from '@/lib/requests/recheck'
import { regulatorComplaint } from '@/lib/requests/regulator'
import { SESSION_COOKIE } from '@/lib/vault'
import { chooseSessionPerson, createVault, lockVault } from '@/lib/vault/core'
import { form, jar, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'

const PASSPHRASE = 'correct horse battery staple'
const REGISTER = 'do-not-call-register'
const TODAY = todayIso()
const clock = { today: TODAY, serverToday: TODAY }

let data: TestDataDir
let sessionToken: string
let zebediah: Profile
let marigold: Profile
/** The handle the app's guard gives while each of them is active. */
let his: ProfileVault
let hers: ProfileVault

/** Zebediah's requests. */
let draftId: string
let formDraftId: string
/** Sent 45 days ago: overdue, with nothing recorded since. */
let sentId: string
/** Overdue, with a complaint prepared and not yet sent. */
let complaintId: string
/** Its complaint was sent 35 days ago: the regulator's complaint can be prepared. */
let lodgeableId: string
/** The broker said it was done 200 days ago: the reminder to check again is due. */
let doneId: string
/** Marigold's own draft. */
let herDraftId: string

const { getRequest, changeRequest } = requestsRepository

/** The version a page that has just read this request would send back with a write. */
function version(id: string): string {
  return getDb().get<{ updated_at: string }>('SELECT updated_at FROM requests WHERE id = ?', id)?.updated_at ?? ''
}

const TABLES = ['vault_meta', 'profiles', 'identifiers', 'brokers', 'requests', 'request_events', 'settings']

/** Everything in the database, to compare before and after. */
function everything(): string {
  const db = getDb()
  return JSON.stringify(TABLES.map((table) => db.all(`SELECT * FROM ${table} ORDER BY 1`)))
}

/** Every row that is one person's: their profile, details, requests, history and one-off record. */
function rowsOf(profile: Profile): string {
  const db = getDb()
  return JSON.stringify([
    db.all('SELECT * FROM profiles WHERE id = ?', profile.id),
    db.all('SELECT * FROM identifiers WHERE profile_id = ? ORDER BY id', profile.id),
    db.all('SELECT * FROM requests WHERE profile_id = ? ORDER BY id', profile.id),
    db.all(
      `SELECT e.* FROM request_events e JOIN requests r ON r.id = e.request_id
        WHERE r.profile_id = ? ORDER BY e.id`,
      profile.id
    ),
    db.all('SELECT * FROM settings WHERE key = ?', `one_off_actions:${profile.id}`),
  ])
}

/** What an answer may never carry: anything that is his alone, or one of his rows' IDs. */
function hisAlone(): string[] {
  const identifierIds = getDb()
    .all<{ id: string }>('SELECT id FROM identifiers WHERE profile_id = ?', zebediah.id)
    .map((row) => row.id)
  return [
    ...PERSONA_SECRETS.filter((secret) => secret !== PERSONA.lastName),
    zebediah.id,
    ...identifierIds,
  ]
}

async function hisIdentifierIds(): Promise<string[]> {
  return (await listIdentifiers(unscoped, zebediah.id)).map((identifier) => identifier.id)
}

/**
 * What a call answered: its result, or the page it redirected to. Nothing
 * here may throw anything else.
 */
async function answerOf(call: () => Promise<unknown>): Promise<{ result?: unknown; redirect?: string }> {
  try {
    return { result: await call() }
  } catch (error) {
    const message = (error as Error).message
    if (message.startsWith('REDIRECT:')) return { redirect: message.slice('REDIRECT:'.length) }
    throw error
  }
}

const name = { firstName: 'Changed', middleName: '', lastName: 'Name' }

/**
 * Actions that are addressed to a request by its ID: each is called with
 * one of Zebediah's, in a state where the same call from him would change
 * it. For Marigold it must answer with an error and change nothing at all.
 */
const ADDRESSED: Record<string, () => Promise<unknown>> = {
  'requests/saveDraftAction': () =>
    requestActions.saveDraftAction({}, form({ id: draftId, subject: 'Changed', body: 'Changed', version: version(draftId) })),
  'requests/markSentAction': () =>
    requestActions.markSentAction(
      {},
      form({ id: draftId, subject: 'Changed', body: 'Changed', sentDate: TODAY, today: TODAY, version: version(draftId) })
    ),
  'requests/markSubmittedAction': () =>
    requestActions.markSubmittedAction(
      {},
      form({ id: formDraftId, sentDate: TODAY, today: TODAY, version: version(formDraftId) })
    ),
  'requests/discardDraftAction': () => requestActions.discardDraftAction({}, form({ id: draftId })),
  'requests/updateRecipientAction': () => requestActions.updateRecipientAction({}, form({ id: draftId })),
  'requests/rewriteLetterAction': () => requestActions.rewriteLetterAction({}, form({ id: draftId, today: TODAY })),
  'requests/recordReplyAction': () =>
    requestActions.recordReplyAction(
      {},
      form({ id: sentId, kind: 'acknowledged', date: TODAY, note: 'Changed', today: TODAY })
    ),
  'requests/correctSentDateAction': () =>
    requestActions.correctSentDateAction({}, form({ id: sentId, sentDate: addDays(TODAY, -40), today: TODAY })),
  'requests/prepareComplaintAction': () => requestActions.prepareComplaintAction({}, form({ id: sentId, today: TODAY })),
  'requests/saveComplaintAction': () =>
    requestActions.saveComplaintAction(
      {},
      form({ id: complaintId, subject: 'Changed', body: 'Changed', version: version(complaintId) })
    ),
  'requests/markComplaintSentAction': () =>
    requestActions.markComplaintSentAction(
      {},
      form({
        id: complaintId,
        subject: 'Changed',
        body: 'Changed',
        sentDate: TODAY,
        today: TODAY,
        version: version(complaintId),
      })
    ),
  'requests/updateComplaintRecipientAction': () =>
    requestActions.updateComplaintRecipientAction({}, form({ id: complaintId })),
  'requests/discardComplaintAction': () => requestActions.discardComplaintAction({}, form({ id: complaintId })),
  'requests/saveOutcomeAction': () =>
    requestActions.saveOutcomeAction({}, form({ id: lodgeableId, outcome: 'Changed', today: TODAY })),
  'requests/markLodgedAction': () =>
    requestActions.markLodgedAction({}, form({ id: lodgeableId, date: TODAY, today: TODAY })),
  // His request that was done 200 days ago: its reminder is his to answer.
  'requests/prepareAgainAction': () => requestActions.prepareAgainAction({}, form({ id: doneId, today: TODAY })),
  'requests/dismissRecheckAction': () => requestActions.dismissRecheckAction({}, form({ id: doneId, today: TODAY })),
}

/**
 * Actions that take no request: they work on the active person, whoever
 * that is. Each is called for Marigold, with Zebediah's IDs wherever the
 * form has room for one. Her rows may change; his may not.
 */
const OWN: Record<string, () => Promise<unknown>> = {
  'brokers/prepareRequestAction': async () => {
    // A broker and kind he has an open draft for, with every detail of his ticked.
    const fields = form({ slug: 'equifax-marketing-au', kind: 'access', channel: 'email', today: TODAY })
    for (const id of await hisIdentifierIds()) fields.append('identifier', id)
    return brokerActions.prepareRequestAction({}, fields)
  },
  'onboarding/createProfileAction': () =>
    onboardingActions.createProfileAction({
      name,
      formerNames: [],
      place: { country: 'AU', region: 'NSW' },
      addresses: [],
      phones: [],
      emails: [{ address: 'changed@example.test', isContact: true }],
    }),
  'other-actions/markOneOffDoneAction': () =>
    otherActions.markOneOffDoneAction({}, form({ action: REGISTER, date: addDays(TODAY, -3), today: TODAY })),
  // He has marked it as done; she has not. Taking "her" mark off must leave his.
  'other-actions/clearOneOffDoneAction': () => otherActions.clearOneOffDoneAction({}, form({ action: REGISTER })),
  // A third person, added while she is active.
  'people/addPersonAction': () =>
    peopleActions.addPersonAction(
      {
        name,
        formerNames: [],
        place: { country: 'AU', region: 'NSW' },
        addresses: [],
        phones: [],
        emails: [{ address: 'changed@example.test', isContact: true }],
      },
      2
    ),
  // It is the active person who goes, whoever the form names: she types her own name and sends his ID.
  'people/removePersonAction': () =>
    peopleActions.removePersonAction({}, form({ firstName: 'Marigold', profile: zebediah.id, id: zebediah.id })),
  // Switching is allowed to anyone who has unlocked the vault. It changes who is shown and not one row.
  'people/switchProfileAction': () =>
    peopleActions.switchProfileAction({}, form({ profile: zebediah.id, from: 'requests', request: herDraftId })),
  'profile/saveNameAction': () => profileActions.saveNameAction(name),
  'profile/saveJurisdictionAction': () => profileActions.saveJurisdictionAction({ country: 'AU', region: 'VIC' }),
  'profile/saveAddressesAction': async () => {
    const [address] = (await listIdentifiers(unscoped, zebediah.id, 'address')).map((row) => row.id)
    return profileActions.saveAddressesAction([{ ...SECOND_PERSONA.address, line2: '', line1: '1 Changed Street', id: address }])
  },
  'profile/savePhonesAction': async () => {
    const [phone] = (await listIdentifiers(unscoped, zebediah.id, 'phone')).map((row) => row.id)
    return profileActions.savePhonesAction([{ id: phone, number: '0491 570 158' }])
  },
  'profile/saveEmailsAction': async () => {
    const [email] = (await listIdentifiers(unscoped, zebediah.id, 'email')).map((row) => row.id)
    return profileActions.saveEmailsAction([{ id: email, address: 'changed@example.test', isContact: true }])
  },
  'profile/saveFormerNamesAction': async () => {
    const [formerName] = (await listIdentifiers(unscoped, zebediah.id, 'former_name')).map((row) => row.id)
    return profileActions.saveFormerNamesAction([{ id: formerName, name: 'Changed Name' }])
  },
}

/**
 * Actions about the vault as a whole, which the household shares: they take
 * no ID of a person or of a request, and are covered where they belong
 * (`actions-without-session.test.ts`, `settings/__tests__`, `setup/__tests__`).
 */
const WHOLE_VAULT = [
  'app/lockAction',
  'settings/changePassphraseAction',
  'settings/replaceRecoveryKeyAction',
  'settings/deleteEverythingAction',
  'setup/confirmRecoveryKeyAction',
  'setup/restartSetupAction',
  'setup/setupAction',
  'unlock/unlockAction',
]

/** Gives a draft an address the registry does not have, as if the entry had changed since. */
async function staleRecipient(scope: ProfileVault, id: string): Promise<void> {
  const request = await getRequest(scope, id)
  if (!request) throw new Error('No such request')
  const complaint = request.letter.complaint
  await changeRequest(scope, request, {
    letter: complaint
      ? { ...request.letter, complaint: { ...complaint, recipient: { ...complaint.recipient, email: 'earlier@example.test' } } }
      : { ...request.letter, recipient: { ...request.letter.recipient, email: 'earlier@example.test' } },
  })
}

beforeEach(async () => {
  data = useTestDataDir('other-profile')
  sessionToken = (await createVault(PASSPHRASE, { kdfParams: { N: 2 ** 14, r: 8, p: 1 } })).sessionToken
  jar.set(SESSION_COOKIE, sessionToken)
  listBrokers()

  zebediah = await createProfile(unscoped, FULL_PROFILE)
  his = actingAs(zebediah)
  await setActionDone(his, REGISTER, addDays(TODAY, -10))
  const prepare = async (scope: ProfileVault, brokerSlug: string, channel: string, kind = 'stop_marketing') => {
    const prepared = await prepareRequest(scope, { brokerSlug, kind, channel, today: TODAY })
    if (!prepared.ok) throw new Error(prepared.reason)
    return prepared.id
  }
  draftId = await prepare(his, 'equifax-marketing-au', 'email')
  // A second open draft of his, for the kind Marigold asks for below.
  await prepare(his, 'equifax-marketing-au', 'email', 'access')
  formDraftId = await prepare(his, 'experian-au', 'web_form')
  await staleRecipient(his, draftId)
  sentId = await prepare(his, 'quantium-au', 'email')
  await markSent(his, sentId, { sentDate: addDays(TODAY, -45) }, clock)
  complaintId = await prepare(his, 'cotality-au', 'email')
  await markSent(his, complaintId, { sentDate: addDays(TODAY, -45) }, clock)
  const complaint = await prepareComplaint(his, complaintId, {}, clock)
  if (!complaint.ok) throw new Error(complaint.reason)
  await staleRecipient(his, complaintId)
  lodgeableId = await prepare(his, 'contactout-au', 'email')
  await markSent(his, lodgeableId, { sentDate: addDays(TODAY, -90) }, clock)
  await prepareComplaint(his, lodgeableId, {}, clock)
  const complained = await markComplaintSent(his, lodgeableId, { sentDate: addDays(TODAY, -35) }, clock)
  if (!complained.ok) throw new Error(complained.reason)

  doneId = await prepare(his, 'lusha-au', 'email')
  await markSent(his, doneId, { sentDate: addDays(TODAY, -220) }, clock)
  const done = await recordReply(his, doneId, { kind: 'completed', date: addDays(TODAY, -200) }, clock)
  if (!done.ok) throw new Error(done.reason)

  // After the letters were written: his draft now carries a name his profile no longer gives.
  await updateProfileName(unscoped, zebediah.id, { firstName: 'Zeb', lastName: PERSONA.lastName })

  marigold = await createProfile(unscoped, SECOND_PROFILE, { after: 1 })
  hers = actingAs(marigold)
  herDraftId = await prepare(hers, 'quantium-au', 'email')

  // The session works on Marigold from here.
  expect(chooseSessionPerson(sessionToken, marigold.id)).toBe(true)
  expect((await getActiveProfile(unscoped))?.id).toBe(marigold.id)
  revalidated.length = 0
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

describe('his requests are his: each of these, called by him, changes one', () => {
  // Without this, "nothing changed" below could pass because the call was one that never changes anything.
  it.each(Object.keys(ADDRESSED))('%s', async (label) => {
    chooseSessionPerson(sessionToken, zebediah.id)
    const before = everything()
    const answer = await answerOf(ADDRESSED[label])
    expect((answer.result as { error?: string } | undefined)?.error).toBeUndefined()
    expect(everything()).not.toBe(before)
  })
})

describe.each(Object.keys(ADDRESSED))('%s, sent by Marigold with one of Zebediah’s request IDs', (label) => {
  it('answers that there is no such request, and changes nothing', async () => {
    const before = everything()

    const answer = await answerOf(ADDRESSED[label])

    // An error, never the request's page, and never the answer of a write that went through.
    expect(answer.redirect).toBeUndefined()
    const result = answer.result as { error?: string; saved?: boolean; stale?: boolean; version?: string; note?: string }
    expect(result.error).toEqual(expect.any(String))
    expect(result.saved).toBeUndefined()
    expect(result.version).toBeUndefined()
    // Not even "this request was changed elsewhere": that would say it exists.
    expect(result.stale).toBeUndefined()
    for (const secret of hisAlone()) expect(JSON.stringify(result)).not.toContain(secret)

    expect(everything()).toBe(before)
    expect(revalidated).toEqual([])
  })
})

describe.each(Object.keys(OWN))('%s, sent by Marigold', (label) => {
  it('leaves every row of Zebediah’s as it was, and tells her nothing of his', async () => {
    const before = rowsOf(zebediah)

    const answer = await answerOf(OWN[label])

    expect(rowsOf(zebediah)).toBe(before)
    for (const secret of hisAlone()) {
      expect(JSON.stringify(answer.result ?? null), secret).not.toContain(secret)
      expect(answer.redirect ?? '', secret).not.toContain(secret)
    }
    // Whatever page is read afresh, none is named by one of his IDs.
    for (const path of revalidated) {
      for (const id of [draftId, formDraftId, sentId, complaintId, lodgeableId]) expect(path).not.toContain(id)
    }
  })
})

describe('what she changes is hers', () => {
  it('saves her own name, place and details, with IDs of her own even when the form named his', async () => {
    const hisIds = await hisIdentifierIds()
    for (const label of Object.keys(OWN).filter((key) => key.startsWith('profile/'))) {
      expect(await OWN[label](), label).toEqual({ ok: true })
    }
    const stored = getDb().get<{ jurisdiction: string }>('SELECT jurisdiction FROM profiles WHERE id = ?', marigold.id)
    expect(stored?.jurisdiction).toBe('AU-VIC')
    const mine = await listIdentifiers(unscoped, marigold.id)
    expect(mine.map((identifier) => identifier.value).sort()).toEqual(
      ['+61491570158', '1 Changed Street, Newtown NSW 2042, Australia', 'Changed Name', 'changed@example.test'].sort()
    )
    for (const identifier of mine) expect(hisIds).not.toContain(identifier.id)
    // His are all still there, under their own IDs.
    expect((await hisIdentifierIds()).sort()).toEqual(hisIds.sort())
  })

  it('prepares her request with her details only, whatever identifier IDs the form sends', async () => {
    const hisIds = await hisIdentifierIds()
    const fields = form({ slug: 'equifax-marketing-au', kind: 'access', channel: 'email', today: TODAY })
    for (const id of hisIds) fields.append('identifier', id)

    const answer = await answerOf(() => brokerActions.prepareRequestAction({}, fields))

    // A draft of her own, not his open draft for the same broker and kind.
    const id = answer.redirect?.replace('/requests/', '') ?? ''
    const request = await getRequest(hers, id)
    expect(request).toMatchObject({ profileId: marigold.id, status: 'draft', kind: 'access' })
    expect(await getRequest(his, id)).toBeNull()

    const letter = JSON.stringify(request?.letter)
    expect(letter).toContain('Marigold Quartermaine')
    expect(letter).toContain('marigold.q@example.test')
    for (const secret of hisAlone()) expect(letter, secret).not.toContain(secret)
    expect(request?.letter.identifierIds).toEqual([(await getContactMailbox(unscoped, marigold.id))?.id])
  })

  it('marks the one-off action as done for her, in a row of her own, and takes only her mark off', async () => {
    expect(await OWN['other-actions/markOneOffDoneAction']()).toEqual({ saved: true })
    expect(await getDoneActions(hers)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -3) } })
    expect(await getDoneActions(his)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -10) } })

    expect(await OWN['other-actions/clearOneOffDoneAction']()).toEqual({ saved: true })
    expect(await getDoneActions(hers)).toEqual({})
    expect(await getDoneActions(his)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -10) } })
  })

  it('does not make her a second profile from the first-run form', async () => {
    const answer = (await OWN['onboarding/createProfileAction']()) as { ok: boolean }
    expect(answer.ok).toBe(false)
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(2)
  })
})

/**
 * Every repository function that reads or writes a request or its history,
 * called with Marigold's handle and one of Zebediah's rows. Each gives the
 * answer it gives for a row that does not exist.
 */
const REPOSITORY: Record<string, (hisOwnChangeIsDone: () => void) => Promise<void>> = {
  'requests/getRequest': async () => {
    for (const id of [draftId, formDraftId, sentId, complaintId, lodgeableId]) expect(await getRequest(hers, id)).toBeNull()
    expect(await getRequest(hers, herDraftId)).toMatchObject({ profileId: marigold.id })
  },
  'requests/getRequestSummary': async () => {
    expect(requestsRepository.getRequestSummary(hers, sentId)).toBeNull()
    expect(requestsRepository.getRequestSummary(hers, herDraftId)).toMatchObject({ id: herDraftId })
  },
  'requests/listRequestSummaries': async () => {
    expect(requestsRepository.listRequestSummaries(hers).map((request) => request.id)).toEqual([herDraftId])
    expect(requestsRepository.listRequestSummaries(his).map((request) => request.id)).not.toContain(herDraftId)
    expect(requestsRepository.listRequestSummaries(his)).toHaveLength(7)
  },
  'requests/findOpenDraft': async () => {
    // He has an open draft for this broker and kind. She has none.
    expect(requestsRepository.findOpenDraft(his, 'equifax-marketing-au', 'stop_marketing')).toBe(draftId)
    expect(requestsRepository.findOpenDraft(hers, 'equifax-marketing-au', 'stop_marketing')).toBeNull()
  },
  'requests/createDraftOnce': async () => {
    // "An open draft is given back instead of a second one" never gives back someone else's.
    const mine = await getRequest(his, draftId)
    const made = await requestsRepository.createDraftOnce(hers, {
      brokerSlug: 'equifax-marketing-au',
      kind: 'stop_marketing',
      legalBasis: 'APP 7',
      channel: 'email',
      refToken: 'RM-TEST22',
      templateId: 'au-app7',
      templateVersion: 1,
      letter: { ...mine!.letter, subject: 'Hers', body: 'Hers', identifierIds: [] },
    })
    expect(made.created).toBe(true)
    expect(made.id).not.toBe(draftId)
    expect(getDb().get('SELECT profile_id FROM requests WHERE id = ?', made.id)).toEqual({ profile_id: marigold.id })
  },
  'requests/listFollowUps': async (hisOwnChangeIsDone) => {
    // He prepares a new request from the reminder on his done one. She is told of neither.
    const again = await prepareAgain(his, doneId, clock)
    if (!again.ok) throw new Error(again.reason)
    hisOwnChangeIsDone()
    expect(requestsRepository.listFollowUps(his, doneId)).toHaveLength(1)
    expect(requestsRepository.listFollowUps(hers, doneId)).toEqual([])
    // A draft of hers cannot be hung on a request of his.
    await expect(
      requestsRepository.createDraftOnce(
        hers,
        {
          brokerSlug: 'lusha-au',
          kind: 'stop_marketing',
          legalBasis: 'APP 7',
          channel: 'email',
          refToken: 'RM-TEST33',
          templateId: 'au-app7',
          templateVersion: 1,
          letter: { recipient: { name: 'Lusha' }, subject: 'Hers', body: 'Hers', identifierIds: [], responseDays: 30 },
        },
        { request: (await getRequest(his, sentId))!, event: { type: 'recheck_prepared', occurredAt: TODAY } }
      )
    ).rejects.toThrow('has changed since it was read')
    expect(requestsRepository.listRequestSummaries(hers).map((request) => request.id)).toEqual([herDraftId])
  },
  'requests/discardDraft': async () => {
    expect(requestsRepository.discardDraft(hers, draftId)).toBe(false)
    expect(await getRequest(his, draftId)).not.toBeNull()
  },
  'requests/removeAllRequests': async () => {
    // Part of removing a person: with her handle it is her requests that go, and none of his.
    expect(getDb().transaction(() => requestsRepository.removeAllRequests(hers))).toBe(1)
    expect(requestsRepository.listRequestSummaries(hers)).toEqual([])
    expect(requestsRepository.listRequestSummaries(his)).toHaveLength(7)
  },
  // The four writers are given his request exactly as he would read it: a true copy of its state and version.
  'requests/writeRequest': async () => {
    const current = (await getRequest(his, sentId))!
    expect(await requestsRepository.writeRequest(hers, current, { status: 'closed' })).toBeNull()
  },
  'requests/changeRequest': async () => {
    const current = (await getRequest(his, sentId))!
    expect(
      await changeRequest(hers, current, { status: 'closed', event: { type: 'closed', occurredAt: TODAY, note: 'Hers' } })
    ).toBe(false)
  },
  'requests/saveDraftLetter': async () => {
    const current = (await getRequest(his, draftId))!
    expect(await requestsRepository.saveDraftLetter(hers, current, { subject: 'Hers', body: 'Hers' })).toBeNull()
  },
  'requests/markRequestSent': async () => {
    const current = (await getRequest(his, draftId))!
    expect(await requestsRepository.markRequestSent(hers, current, { sentAt: TODAY, dueAt: addDays(TODAY, 30) })).toBe(false)
  },
  'request-events/listRequestEvents': async () => {
    expect(await eventsRepository.listRequestEvents(his, sentId)).not.toEqual([])
    expect(await eventsRepository.listRequestEvents(hers, sentId)).toEqual([])
  },
  'request-events/listEventHeads': async () => {
    expect(new Set(eventsRepository.listEventHeads(hers).map((head) => head.requestId))).toEqual(new Set([herDraftId]))
  },
  'request-events/appendRequestEvent': async () => {
    expect(
      await eventsRepository.appendRequestEvent(hers, { requestId: sentId, type: 'note', occurredAt: TODAY, note: 'Hers' })
    ).toBeNull()
  },
}

/** Exports of the two repositories that are not one person's, and why. */
const NOT_PER_PERSON: Record<string, string> = {
  'requests/FollowedRequestChangedError': 'an error, not a reader: thrown when a draft is hung on a request that is not as it was read',
  'requests/refTokenExists': 'a reference code is unique across the vault, so a new one is checked against everyone’s',
  'requests/listEveryoneSummaries':
    'the dashboard’s “Everyone” lists every person’s requests on purpose: readable columns only, nothing sealed, and nothing can be changed through it',
  'request-events/listEveryoneEventHeads': 'the kinds and dates of events for that same list, and for nothing else',
  'request-events/insertRequestEvent':
    'writes inside another repository function’s transaction, after that function has matched the request to its profile',
}

describe('the repositories, asked by Marigold for a row of Zebediah’s', () => {
  it.each(Object.keys(REPOSITORY))('%s finds nothing and writes nothing', async (label) => {
    let before = rowsOf(zebediah)
    // A check that first has him change something of his own says when that is done.
    await REPOSITORY[label](() => {
      before = rowsOf(zebediah)
    })
    expect(rowsOf(zebediah)).toBe(before)
  })

  it('finds none of his details under her profile, and gives her mailbox, not his', async () => {
    const hisIds = await hisIdentifierIds()
    expect(hisIds.length).toBeGreaterThan(3)
    expect(await getIdentifiersByIds(hers, marigold.id, hisIds)).toEqual([])
    expect((await listIdentifiers(hers, marigold.id)).map((identifier) => identifier.profileId)).toEqual(
      Array.from({ length: 3 }, () => marigold.id)
    )
    expect((await getContactMailbox(hers, marigold.id))?.value).toBe('marigold.q@example.test')
  })

  it('does not take over a row of his when her details are replaced under his row’s ID', async () => {
    const before = rowsOf(zebediah)
    const [hisEmail] = await listIdentifiers(unscoped, zebediah.id, 'email')
    const saved = await replaceEmails(hers, marigold.id, [{ id: hisEmail.id, address: 'changed@example.test', isContact: true }])
    expect(saved).toHaveLength(1)
    expect(saved[0].id).not.toBe(hisEmail.id)
    expect(rowsOf(zebediah)).toBe(before)
  })

  it('lists her one-off actions without his mark, and the regulator’s text of his request is not found', async () => {
    expect((await listOneOffActions(hers, marigold)).map((listed) => listed.doneOn)).toEqual([null])
    expect((await listOneOffActions(his, zebediah)).map((listed) => listed.doneOn)).toEqual([addDays(TODAY, -10)])

    expect(await regulatorComplaint(his, lodgeableId, TODAY)).toMatchObject({ ok: true })
    expect(await regulatorComplaint(hers, lodgeableId, TODAY)).toEqual({ ok: false, reason: 'not_found' })
  })
})

describe('the lists above', () => {
  it('name every server action in the app', () => {
    const modules: Record<string, Record<string, unknown>> = {
      app: appActions,
      brokers: brokerActions,
      onboarding: onboardingActions,
      'other-actions': otherActions,
      people: peopleActions,
      profile: profileActions,
      requests: requestActions,
      settings: settingsActions,
      setup: setupActions,
      unlock: unlockActions,
    }
    const exported = Object.entries(modules).flatMap(([module, exports]) =>
      Object.entries(exports)
        .filter(([, value]) => typeof value === 'function')
        .map(([name]) => `${module}/${name}`)
    )
    expect(exported.sort()).toEqual([...Object.keys(ADDRESSED), ...Object.keys(OWN), ...WHOLE_VAULT].sort())
  })

  it('name every function of the requests and request-events repositories', () => {
    const exported = Object.entries({ requests: requestsRepository, 'request-events': eventsRepository }).flatMap(
      ([module, exports]) =>
        Object.entries(exports)
          .filter(([, value]) => typeof value === 'function')
          .map(([name]) => `${module}/${name}`)
    )
    expect(exported.sort()).toEqual([...Object.keys(REPOSITORY), ...Object.keys(NOT_PER_PERSON)].sort())
  })
})

describe('where a handle for one person’s rows may be made', () => {
  /** Every source file under `src` that is not a test. */
  function sources(dir: string, found: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__' && entry.name !== 'test-support') sources(path, found)
      } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
        found.push(path)
      }
    }
    return found
  }

  it('is the guard for the active profile, and nowhere else', () => {
    const root = join(process.cwd(), 'src')
    const callers = sources(root)
      .filter((path) => /\bforProfile\(/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(root, path))
    // `scope.ts` defines it. A page or an action that built its own handle
    // from an ID out of a form or a URL would undo everything tested above.
    expect(callers.sort()).toEqual(['lib/profile/guard.ts', 'lib/profile/scope.ts'])
  })

  it('never reads the requests table outside the two repositories', () => {
    const root = join(process.cwd(), 'src')
    const readers = sources(root)
      .filter((path) => /\b(FROM|UPDATE|INTO|JOIN)\s+(requests|request_events)\b/i.test(readFileSync(path, 'utf8')))
      .map((path) => relative(root, path))
    expect(readers.sort()).toEqual([
      'lib/db/repositories/request-events.ts',
      'lib/db/repositories/requests.ts',
    ])
  })
})
