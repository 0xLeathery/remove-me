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
 * Then the same from the other side: a page that was rendered for one of
 * them, sending its form once the session works on the other (a tab that
 * has not noticed a switch, a form left open across one). Every action
 * that writes for a person is called with the person mark of the page
 * before the switch, and with no mark at all. Each must answer that the
 * page was for someone else, and change no row of either of them.
 *
 * A new server action must be added to one of the three lists below, and a
 * new export of the five repositories to `REPOSITORY`, `DETAILS` or
 * `NOT_PER_PERSON`: the tests under "the lists above" fail until they are.
 * An action in `ADDRESSED` or `OWN` is called with a stale mark and with
 * none without being named anywhere else.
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
import * as identifiersRepository from '@/lib/db/repositories/identifiers'
import * as oneOffRepository from '@/lib/db/repositories/one-off-actions'
import * as profilesRepository from '@/lib/db/repositories/profiles'
import type { Profile } from '@/lib/db/repositories/profiles'
import * as eventsRepository from '@/lib/db/repositories/request-events'
import * as requestsRepository from '@/lib/db/repositories/requests'
import { detailsStamp, webFormDisclosure } from '@/lib/requests/disclosed'
import { listOneOffActions } from '@/lib/one-off-actions'
import { getActiveProfile } from '@/lib/profile/guard'
import { PERSON_CHANGED } from '@/lib/profile/mark'
import type { ProfileVault } from '@/lib/profile/scope'
import { listBrokers } from '@/lib/registry'
import { markComplaintSent, prepareComplaint } from '@/lib/requests/complaint'
import { markSent, prepareRequest } from '@/lib/requests/prepare'
import { recordReply } from '@/lib/requests/replies'
import { prepareAgain } from '@/lib/requests/recheck'
import { regulatorComplaint } from '@/lib/requests/regulator'
import { SESSION_COOKIE } from '@/lib/vault'
import { chooseSessionPerson, createVault, lockVault } from '@/lib/vault/core'
import { form, jar, pageMark, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'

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
let formDetails: string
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
const { getContactMailbox, getIdentifiersByIds, listIdentifiers, replaceEmails } = identifiersRepository
const { getDoneActions, setActionDone } = oneOffRepository
const { createProfile, updateProfileName } = profilesRepository

/**
 * The person mark a call presents as its page's: a string (the session's
 * own for a page rendered just now, `pageMark()`, or an older one), or
 * `false` for none.
 */
type Sent = string | false

/** The mark as an action that takes arguments is given it. */
const argument = (person: Sent) => (person === false ? undefined : person)

/** The mark of the pages rendered while Zebediah was the active person, before the switch to Marigold. */
let hisPagesMark: string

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
const ADDRESSED: Record<string, (person: Sent) => Promise<unknown>> = {
  'requests/saveDraftAction': (person) =>
    requestActions.saveDraftAction({}, form({ id: draftId, subject: 'Changed', body: 'Changed', version: version(draftId) }, { person })),
  'requests/markSentAction': (person) =>
    requestActions.markSentAction(
      {},
      form({ id: draftId, subject: 'Changed', body: 'Changed', sentDate: TODAY, today: TODAY, version: version(draftId) }, { person })
    ),
  'requests/markSubmittedAction': (person) =>
    requestActions.markSubmittedAction(
      {},
      form({ id: formDraftId, sentDate: TODAY, today: TODAY, version: version(formDraftId), details: formDetails }, { person })
    ),
  'requests/discardDraftAction': (person) => requestActions.discardDraftAction({}, form({ id: draftId }, { person })),
  'requests/updateRecipientAction': (person) => requestActions.updateRecipientAction({}, form({ id: draftId }, { person })),
  'requests/rewriteLetterAction': (person) => requestActions.rewriteLetterAction({}, form({ id: draftId, today: TODAY }, { person })),
  'requests/recordReplyAction': (person) =>
    requestActions.recordReplyAction(
      {},
      form({ id: sentId, kind: 'acknowledged', date: TODAY, note: 'Changed', today: TODAY }, { person })
    ),
  'requests/correctSentDateAction': (person) =>
    requestActions.correctSentDateAction({}, form({ id: sentId, sentDate: addDays(TODAY, -40), today: TODAY }, { person })),
  'requests/prepareComplaintAction': (person) => requestActions.prepareComplaintAction({}, form({ id: sentId, today: TODAY }, { person })),
  'requests/saveComplaintAction': (person) =>
    requestActions.saveComplaintAction(
      {},
      form({ id: complaintId, subject: 'Changed', body: 'Changed', version: version(complaintId) }, { person })
    ),
  'requests/markComplaintSentAction': (person) =>
    requestActions.markComplaintSentAction(
      {},
      form({
        id: complaintId,
        subject: 'Changed',
        body: 'Changed',
        sentDate: TODAY,
        today: TODAY,
        version: version(complaintId),
      }, { person })
    ),
  'requests/updateComplaintRecipientAction': (person) =>
    requestActions.updateComplaintRecipientAction({}, form({ id: complaintId }, { person })),
  'requests/discardComplaintAction': (person) => requestActions.discardComplaintAction({}, form({ id: complaintId }, { person })),
  'requests/saveOutcomeAction': (person) =>
    requestActions.saveOutcomeAction({}, form({ id: lodgeableId, outcome: 'Changed', today: TODAY }, { person })),
  'requests/markLodgedAction': (person) =>
    requestActions.markLodgedAction({}, form({ id: lodgeableId, date: TODAY, today: TODAY }, { person })),
  // His request that was done 200 days ago: its reminder is his to answer.
  'requests/prepareAgainAction': (person) => requestActions.prepareAgainAction({}, form({ id: doneId, today: TODAY }, { person })),
  'requests/dismissRecheckAction': (person) => requestActions.dismissRecheckAction({}, form({ id: doneId, today: TODAY }, { person })),
}

/**
 * Actions that take no request: they work on the active person, whoever
 * that is. Each is called for Marigold, with Zebediah's IDs wherever the
 * form has room for one. Her rows may change; his may not.
 */
const OWN: Record<string, (person: Sent) => Promise<unknown>> = {
  'brokers/prepareRequestAction': async (person) => {
    // A broker and kind he has an open draft for, with every detail of his ticked.
    const fields = form({ slug: 'equifax-marketing-au', kind: 'access', channel: 'email', today: TODAY }, { person })
    for (const id of await hisIdentifierIds()) fields.append('identifier', id)
    return brokerActions.prepareRequestAction({}, fields)
  },
  'onboarding/createProfileAction': (person) =>
    onboardingActions.createProfileAction({
      name,
      formerNames: [],
      place: { country: 'AU', region: 'NSW' },
      addresses: [],
      phones: [],
      emails: [{ address: 'changed@example.test', isContact: true }],
    }, argument(person)),
  'other-actions/markOneOffDoneAction': (person) =>
    otherActions.markOneOffDoneAction({}, form({ action: REGISTER, date: addDays(TODAY, -3), today: TODAY }, { person })),
  // He has marked it as done; she has not. Taking "her" mark off must leave his.
  'other-actions/clearOneOffDoneAction': (person) => otherActions.clearOneOffDoneAction({}, form({ action: REGISTER }, { person })),
  // A third person, added while she is active.
  'people/addPersonAction': (person) =>
    peopleActions.addPersonAction(
      {
        name,
        formerNames: [],
        place: { country: 'AU', region: 'NSW' },
        addresses: [],
        phones: [],
        emails: [{ address: 'changed@example.test', isContact: true }],
      },
      2,
      argument(person)
    ),
  // It is the active person who goes, whoever the form names: she types her own name and sends his ID.
  'people/removePersonAction': (person) =>
    peopleActions.removePersonAction(
      {},
      form({ firstName: 'Marigold', passphrase: PASSPHRASE, profile: zebediah.id, id: zebediah.id }, { person })
    ),
  // Switching is allowed to anyone who has unlocked the vault. It changes who is shown and not one row.
  'people/switchProfileAction': (person) =>
    peopleActions.switchProfileAction({}, form({ profile: zebediah.id, from: 'requests', request: herDraftId }, { person })),
  'profile/saveNameAction': (person) => profileActions.saveNameAction(name, argument(person)),
  'profile/saveJurisdictionAction': (person) => profileActions.saveJurisdictionAction({ country: 'AU', region: 'VIC' }, argument(person)),
  'profile/saveAddressesAction': async (person) => {
    const [address] = (await listIdentifiers(unscoped, zebediah.id, 'address')).map((row) => row.id)
    return profileActions.saveAddressesAction([{ ...SECOND_PERSONA.address, line2: '', line1: '1 Changed Street', id: address }], argument(person))
  },
  'profile/savePhonesAction': async (person) => {
    const [phone] = (await listIdentifiers(unscoped, zebediah.id, 'phone')).map((row) => row.id)
    return profileActions.savePhonesAction([{ id: phone, number: '0491 570 158' }], argument(person))
  },
  'profile/saveEmailsAction': async (person) => {
    const [email] = (await listIdentifiers(unscoped, zebediah.id, 'email')).map((row) => row.id)
    return profileActions.saveEmailsAction([{ id: email, address: 'changed@example.test', isContact: true }], argument(person))
  },
  'profile/saveFormerNamesAction': async (person) => {
    const [formerName] = (await listIdentifiers(unscoped, zebediah.id, 'former_name')).map((row) => row.id)
    return profileActions.saveFormerNamesAction([{ id: formerName, name: 'Changed Name' }], argument(person))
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

  // What the guided page of his web-form draft, loaded now, would send back for the details it shows.
  formDetails = detailsStamp((await webFormDisclosure(his, (await getRequest(his, formDraftId))!)).list)

  marigold = await createProfile(unscoped, SECOND_PROFILE, { after: 1 })
  hers = actingAs(marigold)
  herDraftId = await prepare(hers, 'quantium-au', 'email')

  // The session works on Marigold from here. A page rendered before this moment was for him.
  expect((await getActiveProfile(unscoped))?.id).toBe(zebediah.id)
  hisPagesMark = pageMark()
  expect(chooseSessionPerson(sessionToken, marigold.id)).toBe(true)
  expect(pageMark()).not.toBe(hisPagesMark)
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
    const answer = await answerOf(() => ADDRESSED[label](pageMark()))
    expect((answer.result as { error?: string } | undefined)?.error).toBeUndefined()
    expect(everything()).not.toBe(before)
  })
})

describe.each(Object.keys(ADDRESSED))('%s, sent by Marigold with one of Zebediah’s request IDs', (label) => {
  it('answers that there is no such request, and changes nothing', async () => {
    const before = everything()

    const answer = await answerOf(() => ADDRESSED[label](pageMark()))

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

    const answer = await answerOf(() => OWN[label](pageMark()))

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
      expect(await OWN[label](pageMark()), label).toEqual({ ok: true })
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
    expect(await OWN['other-actions/markOneOffDoneAction'](pageMark())).toEqual({ saved: true })
    expect(await getDoneActions(hers)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -3) } })
    expect(await getDoneActions(his)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -10) } })

    expect(await OWN['other-actions/clearOneOffDoneAction'](pageMark())).toEqual({ saved: true })
    expect(await getDoneActions(hers)).toEqual({})
    expect(await getDoneActions(his)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -10) } })
  })

  it('does not make her a second profile from the first-run form', async () => {
    const answer = (await OWN['onboarding/createProfileAction'](pageMark())) as { ok: boolean }
    expect(answer.ok).toBe(false)
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(2)
  })
})

/** Actions for a person that present no person mark, and why that is safe. */
const NEEDS_NO_MARK: Record<string, string> = {
  'people/switchProfileAction':
    'names the person to show by their ID and writes no row; it is how a page that shows someone else gets back in step',
}

/** Every action that writes for the person its page showed: all of the two lists but the one above. */
const MARKED = [...Object.keys(ADDRESSED), ...Object.keys(OWN)].filter((label) => !(label in NEEDS_NO_MARK))

/** Marked actions that change nothing in this vault even from the right page, and where their own test is. */
const REFUSED_ANYWAY: Record<string, string> = {
  'onboarding/createProfileAction':
    'a profile exists, so the first-run form is refused whatever it sends; its stale and missing mark are tested on an empty vault in onboarding/__tests__/actions.test.ts',
}

describe('a page that was rendered for someone else', () => {
  beforeEach(async () => {
    // She has marked the register too, so that taking her mark off would change a row.
    await setActionDone(hers, REGISTER, addDays(TODAY, -5))
  })

  /** The person for whom the call would go through: his requests are his, the rest is the active person's. */
  function activeFor(label: string): void {
    if (label in ADDRESSED) chooseSessionPerson(sessionToken, zebediah.id)
    revalidated.length = 0
  }

  const call = (label: string, person: Sent) => (ADDRESSED[label] ?? OWN[label])(person)

  // Without this, "nothing changed" below could pass because the call was one that never changes anything.
  it.each(Object.keys(OWN).filter((label) => MARKED.includes(label) && !(label in REFUSED_ANYWAY)))(
    '%s, from a page rendered for the active person, changes something',
    async (label) => {
      activeFor(label)
      const before = everything()
      const answer = await answerOf(() => call(label, pageMark()))
      expect((answer.result as { error?: string } | undefined)?.error).toBeUndefined()
      expect(everything()).not.toBe(before)
    }
  )

  describe.each(MARKED)('%s', (label) => {
    it.each([
      ['the mark of a page rendered before the switch', (): Sent => hisPagesMark],
      ['a mark that was never the session’s', (): Sent => 'x'.repeat(22)],
      ['no mark', (): Sent => false],
    ])('answers that the page was for someone else when it sends %s, and changes no row of either person', async (_what, sent) => {
      activeFor(label)
      const before = everything()

      const answer = await answerOf(() => call(label, sent()))

      // Never a redirect into a page, and never the answer of a write that went through.
      expect(answer.redirect).toBeUndefined()
      const result = answer.result as { ok?: boolean; error?: string; saved?: boolean; version?: string; stale?: boolean }
      expect(result.error).toBe(PERSON_CHANGED)
      expect(result.ok).not.toBe(true)
      expect(result.saved).toBeUndefined()
      expect(result.version).toBeUndefined()
      expect(result.stale).toBeUndefined()

      expect(everything()).toBe(before)
      expect(revalidated).toEqual([])
    })
  })

  it('still switches, and still writes no row, when the switch itself carries a stale mark or none', async () => {
    for (const sent of [hisPagesMark, false] as const) {
      chooseSessionPerson(sessionToken, marigold.id)
      const before = everything()
      const answer = await answerOf(() => OWN['people/switchProfileAction'](sent))
      expect(answer.redirect).toBe('/requests')
      expect((await getActiveProfile(unscoped))?.id).toBe(zebediah.id)
      expect(everything()).toBe(before)
    }
  })

  it('accepts the page again after a “switch” to the person it already shows', async () => {
    const hersPage = pageMark()
    const answer = await answerOf(() =>
      peopleActions.switchProfileAction({}, form({ profile: marigold.id, from: 'profile' }, { person: false }))
    )
    expect(answer.redirect).toBe('/profile')
    // Nothing changed, so her open pages are still hers: no new mark, and their forms are accepted.
    expect(pageMark()).toBe(hersPage)
    expect(await OWN['profile/saveNameAction'](hersPage)).toEqual({ ok: true })
  })
})

/**
 * Every repository function that reads or writes a person's rows, called
 * for Marigold (her handle, or her profile ID where the function takes
 * one) with one of Zebediah's rows. Each gives the answer it gives for a
 * row that does not exist, and none changes a row of his.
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
  'identifiers/listIdentifiers': async () => {
    const hisIds = await hisIdentifierIds()
    const mine = await listIdentifiers(hers, marigold.id)
    expect(mine.map((identifier) => identifier.profileId)).toEqual(Array.from({ length: 3 }, () => marigold.id))
    for (const identifier of mine) expect(hisIds).not.toContain(identifier.id)
  },
  'identifiers/listProfileDetails': async () => {
    const mine = JSON.stringify(await identifiersRepository.listProfileDetails(hers, marigold.id))
    expect(mine).toContain('marigold.q@example.test')
    for (const secret of hisAlone()) expect(mine, secret).not.toContain(secret)
  },
  'identifiers/getIdentifiersByIds': async () => {
    const hisIds = await hisIdentifierIds()
    expect(hisIds.length).toBeGreaterThan(3)
    expect(await getIdentifiersByIds(hers, marigold.id, hisIds)).toEqual([])
  },
  'identifiers/getContactMailbox': async () => {
    expect((await getContactMailbox(hers, marigold.id))?.value).toBe('marigold.q@example.test')
  },
  // The four writers are given one of his rows' IDs: she gets a row of her own, and his is as it was.
  'identifiers/replaceEmails': async () => {
    const [hisEmail] = await listIdentifiers(unscoped, zebediah.id, 'email')
    const saved = await replaceEmails(hers, marigold.id, [{ id: hisEmail.id, address: 'changed@example.test', isContact: true }])
    expect(saved.map((row) => row.id)).not.toContain(hisEmail.id)
  },
  'identifiers/replacePhones': async () => {
    const [hisPhone] = await listIdentifiers(unscoped, zebediah.id, 'phone')
    const saved = await identifiersRepository.replacePhones(hers, marigold.id, [{ id: hisPhone.id, number: '+61491570158' }])
    expect(saved.map((row) => row.id)).not.toContain(hisPhone.id)
  },
  'identifiers/replaceAddresses': async () => {
    const [hisAddress] = await listIdentifiers(unscoped, zebediah.id, 'address')
    const saved = await identifiersRepository.replaceAddresses(hers, marigold.id, [
      { ...SECOND_PERSONA.address, line1: '1 Changed Street', id: hisAddress.id },
    ])
    expect(saved.map((row) => row.id)).not.toContain(hisAddress.id)
  },
  'identifiers/replaceFormerNames': async () => {
    const [hisFormerName] = await listIdentifiers(unscoped, zebediah.id, 'former_name')
    const saved = await identifiersRepository.replaceFormerNames(hers, marigold.id, [
      { id: hisFormerName.id, name: 'Changed Name' },
    ])
    expect(saved.map((row) => row.id)).not.toContain(hisFormerName.id)
  },
  'identifiers/sealDrafts': async () => {
    // Asked to keep his row's ID for a detail of hers: it is not one of her rows, so a new ID is given.
    const [hisEmail] = await listIdentifiers(unscoped, zebediah.id, 'email')
    const herIds = new Set((await listIdentifiers(hers, marigold.id)).map((identifier) => identifier.id))
    const [sealed] = await identifiersRepository.sealDrafts(
      hers,
      'email',
      identifiersRepository.emailDrafts([{ id: hisEmail.id, address: 'changed@example.test', isContact: true }]),
      herIds
    )
    expect(sealed.id).not.toBe(hisEmail.id)
  },
  'profiles/updateProfileName': async () => {
    expect(await updateProfileName(hers, marigold.id, { firstName: 'Changed', lastName: 'Name' })).toBe(true)
  },
  'profiles/updateProfileJurisdiction': async () => {
    expect(profilesRepository.updateProfileJurisdiction(marigold.id, 'AU-VIC')).toBe(true)
  },
  'profiles/removeProfile': async () => {
    // With her handle it is she who goes, with everything of hers, and nothing of his.
    expect(profilesRepository.removeProfile(hers)).toBe('removed')
    expect(await profilesRepository.getProfileById(unscoped, marigold.id)).toBeNull()
    expect((await profilesRepository.listProfiles(unscoped)).map((profile) => profile.id)).toEqual([zebediah.id])
  },
  'one-off-actions/getDoneActions': async () => {
    expect(await getDoneActions(hers)).toEqual({})
    expect(await getDoneActions(his)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -10) } })
  },
  'one-off-actions/setActionDone': async () => {
    await setActionDone(hers, REGISTER, addDays(TODAY, -3))
    expect(await getDoneActions(hers)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -3) } })
    // Taking hers off again leaves his.
    await setActionDone(hers, REGISTER, null)
    expect(await getDoneActions(his)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -10) } })
  },
  'one-off-actions/removeDoneActions': async () => {
    await setActionDone(hers, REGISTER, addDays(TODAY, -3))
    oneOffRepository.removeDoneActions(hers)
    expect(await getDoneActions(hers)).toEqual({})
  },
}

/** Exports of the five repositories that are not one person's, and why. */
const NOT_PER_PERSON: Record<string, string> = {
  'identifiers/emailDrafts': 'turns a form’s values into rows to seal: reads nothing and writes nothing',
  'identifiers/phoneDrafts': 'the same, for phone numbers',
  'identifiers/addressDrafts': 'the same, for addresses',
  'identifiers/formerNameDrafts': 'the same, for former names',
  'identifiers/checkDrafts': 'checks a list against the limits: reads nothing and writes nothing',
  'identifiers/writeIdentifiers':
    'writes inside the transaction of `createProfile` or of a `replace…` function, with rows from `sealDrafts`, whose IDs are that profile’s own or new',
  'profiles/ProfileExistsError': 'an error',
  'profiles/ProfileLimitError': 'an error',
  'profiles/ProfilesChangedError': 'an error',
  'profiles/profileExists': 'whether the vault holds anyone: a count, of readable rows',
  'profiles/countProfiles': 'how many people the vault holds',
  'profiles/getFirstProfile': 'who is active when nobody was chosen: the guard’s own lookup',
  'profiles/listProfiles':
    'the household’s people, for the header’s list, Settings and “Everyone”: one passphrase opens them all, and anyone who unlocked may switch to anyone',
  'profiles/listPeople':
    'the same people by first name, for the same three screens, where one stored name that does not open must not fail the list: that person is listed with no name',
  'profiles/findPerson':
    'the guard’s lookup of who the session works on, and the switch’s check that there is such a person: it answers for someone whose name cannot be read too, with no profile',
  'profiles/getProfileById': 'one person’s profile by ID, for code that already holds that person’s handle',
  'profiles/createProfile': 'adds a person; touches nobody else’s rows (people/__tests__, onboarding/__tests__)',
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

  it('name every function of the repositories that hold a person’s rows', () => {
    const exported = Object.entries({
      requests: requestsRepository,
      'request-events': eventsRepository,
      identifiers: identifiersRepository,
      profiles: profilesRepository,
      'one-off-actions': oneOffRepository,
    }).flatMap(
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

  it('is given to an action only with the page’s person mark: the plain guard is called in a named few places', () => {
    const root = join(process.cwd(), 'src')
    const calls = sources(root).flatMap((path) => {
      const count = readFileSync(path, 'utf8').match(/\bawait requireUnlockedForAction\(/g)?.length ?? 0
      return count > 0 ? [`${relative(root, path)}: ${count}`] : []
    })
    // `requireUnlockedForAction` checks the session and no mark. An action that
    // writes for the active person must not start with it: it starts with
    // `requireProfileForAction` or `requireMarkForAction`, whose mark is a
    // required parameter. The callers below are the two mark guards
    // themselves, the switch (see NEEDS_NO_MARK), and the actions about the
    // vault as a whole (see WHOLE_VAULT).
    expect(calls.sort()).toEqual([
      'app/(app)/people/actions.ts: 1',
      'app/(app)/settings/actions.ts: 3',
      'app/setup/actions.ts: 2',
      'lib/profile/guard.ts: 2',
      // The example in the file's own header.
      'lib/vault/index.ts: 1',
    ])
  })

  it('reaches the forms of every page that has a person guard', () => {
    const root = join(process.cwd(), 'src')
    const pages = sources(join(root, 'app')).filter((path) =>
      /\bawait (requireProfile|requirePersonMark)\(\)/.test(readFileSync(path, 'utf8'))
    )
    expect(pages.length).toBeGreaterThan(10)
    for (const path of pages) {
      const source = readFileSync(path, 'utf8')
      // The guard's mark is taken, and handed to the page's forms.
      expect(source, relative(root, path)).toMatch(/\bmark\b[^\n]*= await (requireProfile|requirePersonMark)\(\)/)
      expect(source, relative(root, path)).toContain('<PersonPage mark={mark}>')
    }
  })

  it('holds every screen behind the vault to the header it is shown under', () => {
    // The header names a person and is not rendered again when a link inside
    // the app is followed. `PersonPage` compares the page's mark with the
    // header's and shows nothing when they differ, so every page of the app's
    // frame must be inside one, the ones that show the whole household too.
    const root = join(process.cwd(), 'src')
    const pages = sources(join(root, 'app', '(app)')).filter((path) => /[\\/]page\.tsx$/.test(path))
    expect(pages.length).toBeGreaterThan(12)
    for (const path of pages) {
      expect(readFileSync(path, 'utf8'), relative(root, path)).toContain('<PersonPage mark={mark}>')
    }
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
