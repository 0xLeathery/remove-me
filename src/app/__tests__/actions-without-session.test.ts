/**
 * Every server action, called by someone who does not hold the session: no
 * cookie, a guessed cookie, and (for a caller with the right cookie) a vault
 * that has locked. None may read or change anything.
 *
 * `setupAction` and `unlockAction` are the two that run without a session by
 * design; their own behaviour is tested in `src/app/setup/__tests__` and
 * `src/lib/vault/__tests__/session.test.ts`.
 *
 * A new action must be added to `ACTIONS` below: the last test fails until
 * every export of every actions module is listed.
 */
import { existsSync } from 'node:fs'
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
import { closeDb, getDb, getDbPath } from '@/lib/db'
import { FULL_PROFILE, PERSONA, SECOND_PROFILE, vault } from '@/lib/db/repositories/__tests__/helpers'
import { setActionDone } from '@/lib/db/repositories/one-off-actions'
import { createProfile, updateProfileName } from '@/lib/db/repositories/profiles'
import { changeRequest, getRequest } from '@/lib/db/repositories/requests'
import { detailsStamp, webFormDisclosure } from '@/lib/requests/disclosed'
import { listBrokers } from '@/lib/registry'
import { markComplaintSent, prepareComplaint } from '@/lib/requests/complaint'
import { markSent, prepareRequest } from '@/lib/requests/prepare'
import { recordReply } from '@/lib/requests/replies'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault, sessionPerson, vaultStatus } from '@/lib/vault/core'
import { form as pageForm, jar, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'

const PASSPHRASE = 'correct horse battery staple'

let data: TestDataDir
let sessionToken: string
/**
 * The person mark of the session, as a page left open still holds it. Every
 * call below presents it: what stops them is the session, not a missing mark.
 */
let held: string
const form = (fields: Record<string, string>) => pageForm(fields, { person: held })
let requestId: string
let formRequestId: string
let formDetails: string
/** A request sent 45 days ago: overdue, with nothing recorded since. */
let sentRequestId: string
/** Another overdue request, with a complaint prepared and not yet sent. */
let complaintRequestId: string
/** A request whose complaint was sent 35 days ago: the regulator's complaint can be prepared. */
let lodgeableRequestId: string
let secondProfileId: string
/** A request the broker said was done 200 days ago: its reminder to check again is due. */
let doneRequestId: string

const name = { firstName: 'Changed', middleName: '', lastName: 'Name' }
const address = { ...PERSONA.address, line2: '', line1: '1 Changed Street' }

/** The version a page that has just read this request would send back with a write. */
function version(id: string): string {
  return getDb().get<{ updated_at: string }>('SELECT updated_at FROM requests WHERE id = ?', id)?.updated_at ?? ''
}

/** Every action that needs the session, with a call that would change something if it were let through. */
const ACTIONS: Record<string, () => Promise<unknown>> = {
  'app/lockAction': () => appActions.lockAction(),
  'brokers/prepareRequestAction': () =>
    brokerActions.prepareRequestAction(
      {},
      // Another kind than the draft made below, so a call let through would create a request.
      form({ slug: 'equifax-marketing-au', kind: 'access', channel: 'email', today: todayIso() })
    ),
  'onboarding/createProfileAction': () =>
    onboardingActions.createProfileAction({
      name,
      formerNames: [],
      place: { country: 'AU', region: 'NSW' },
      addresses: [],
      phones: [],
      emails: [{ address: 'changed@example.test', isContact: true }],
    }, held),
  'other-actions/markOneOffDoneAction': () =>
    otherActions.markOneOffDoneAction(
      {},
      form({ action: 'do-not-call-register', date: addDays(todayIso(), -3), today: todayIso() })
    ),
  // The action is marked as done in `beforeEach`, so a call let through would take the mark off.
  'other-actions/clearOneOffDoneAction': () =>
    otherActions.clearOneOffDoneAction({}, form({ action: 'do-not-call-register' })),
  // A second person is added in `beforeEach`: a call let through would switch to them,
  'people/switchProfileAction': () => peopleActions.switchProfileAction({}, form({ profile: secondProfileId, from: 'requests' })),
  // add a third,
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
      2,
      held
    ),
  // or remove the first, who is the active person of the session.
  'people/removePersonAction': () => peopleActions.removePersonAction({}, form({ firstName: 'Zeb', passphrase: PASSPHRASE })),
  'profile/saveNameAction': () => profileActions.saveNameAction(name, held),
  'profile/saveJurisdictionAction': () => profileActions.saveJurisdictionAction({ country: 'AU', region: 'NSW' }, held),
  'profile/saveAddressesAction': () => profileActions.saveAddressesAction([address], held),
  'profile/savePhonesAction': () => profileActions.savePhonesAction([{ number: '0491 570 157' }], held),
  'profile/saveEmailsAction': () =>
    profileActions.saveEmailsAction([{ address: 'changed@example.test', isContact: true }], held),
  'profile/saveFormerNamesAction': () => profileActions.saveFormerNamesAction([{ name: 'Changed Name' }], held),
  'requests/saveDraftAction': () =>
    requestActions.saveDraftAction(
      {},
      form({ id: requestId, subject: 'Changed', body: 'Changed', version: version(requestId) })
    ),
  'requests/markSentAction': () =>
    requestActions.markSentAction(
      {},
      form({
        id: requestId,
        subject: 'Changed',
        body: 'Changed',
        sentDate: todayIso(),
        today: todayIso(),
        version: version(requestId),
      })
    ),
  'requests/markSubmittedAction': () =>
    requestActions.markSubmittedAction(
      {},
      form({ id: formRequestId, sentDate: todayIso(), today: todayIso(), version: version(formRequestId), details: formDetails })
    ),
  'requests/discardDraftAction': () => requestActions.discardDraftAction({}, form({ id: requestId })),
  'requests/recordReplyAction': () =>
    requestActions.recordReplyAction(
      {},
      form({ id: sentRequestId, kind: 'acknowledged', date: todayIso(), note: 'Changed', today: todayIso() })
    ),
  'requests/correctSentDateAction': () =>
    requestActions.correctSentDateAction(
      {},
      form({ id: sentRequestId, sentDate: addDays(todayIso(), -40), today: todayIso() })
    ),
  'requests/prepareComplaintAction': () =>
    requestActions.prepareComplaintAction({}, form({ id: sentRequestId, today: todayIso() })),
  'requests/saveComplaintAction': () =>
    requestActions.saveComplaintAction(
      {},
      form({ id: complaintRequestId, subject: 'Changed', body: 'Changed', version: version(complaintRequestId) })
    ),
  'requests/markComplaintSentAction': () =>
    requestActions.markComplaintSentAction(
      {},
      form({
        id: complaintRequestId,
        subject: 'Changed',
        body: 'Changed',
        sentDate: todayIso(),
        today: todayIso(),
        version: version(complaintRequestId),
      })
    ),
  // The complaint's address is changed in `beforeEach`, so a call let through would rewrite it.
  'requests/updateComplaintRecipientAction': () =>
    requestActions.updateComplaintRecipientAction({}, form({ id: complaintRequestId })),
  'requests/discardComplaintAction': () => requestActions.discardComplaintAction({}, form({ id: complaintRequestId })),
  'requests/saveOutcomeAction': () =>
    requestActions.saveOutcomeAction({}, form({ id: lodgeableRequestId, outcome: 'Changed', today: todayIso() })),
  'requests/markLodgedAction': () =>
    requestActions.markLodgedAction({}, form({ id: lodgeableRequestId, date: todayIso(), today: todayIso() })),
  // The draft's address is changed in `beforeEach`, so a call let through would rewrite it.
  'requests/updateRecipientAction': () => requestActions.updateRecipientAction({}, form({ id: requestId })),
  // The profile's name is changed in `beforeEach`, so a call let through would write the letter again.
  'requests/rewriteLetterAction': () => requestActions.rewriteLetterAction({}, form({ id: requestId, today: todayIso() })),
  // A request recorded as done 200 days ago: a call let through would answer its reminder.
  'requests/prepareAgainAction': () => requestActions.prepareAgainAction({}, form({ id: doneRequestId, today: todayIso() })),
  'requests/dismissRecheckAction': () =>
    requestActions.dismissRecheckAction({}, form({ id: doneRequestId, today: todayIso() })),
  'settings/deleteEverythingAction': () =>
    settingsActions.deleteEverythingAction({}, form({ confirmation: 'delete everything' })),
  // Both with the right passphrase: a call let through would replace a wrapped key.
  'settings/changePassphraseAction': () =>
    settingsActions.changePassphraseAction(
      {},
      form({ current: PASSPHRASE, passphrase: 'wombat lantern harbour 73', confirmation: 'wombat lantern harbour 73' })
    ),
  'settings/replaceRecoveryKeyAction': () => settingsActions.replaceRecoveryKeyAction({}, form({ passphrase: PASSPHRASE })),
  'setup/confirmRecoveryKeyAction': () => setupActions.confirmRecoveryKeyAction(),
  'setup/restartSetupAction': () => setupActions.restartSetupAction(),
}

/** The two that are the way in. */
const OPEN_BY_DESIGN = ['setup/setupAction', 'unlock/unlockAction']

/** Gives a draft an address the registry does not have, as if the entry had changed since. */
async function staleRecipient(id: string): Promise<void> {
  const request = await getRequest(vault, id)
  if (!request) throw new Error('No such request')
  await changeRequest(vault, request, {
    letter: { ...request.letter, recipient: { ...request.letter.recipient, email: 'earlier@example.test' } },
  })
}

/** The same for a complaint that has not been sent. */
async function staleComplaintRecipient(id: string): Promise<void> {
  const request = await getRequest(vault, id)
  const complaint = request?.letter.complaint
  if (!request || !complaint) throw new Error('No such complaint')
  await changeRequest(vault, request, {
    letter: {
      ...request.letter,
      complaint: { ...complaint, recipient: { ...complaint.recipient, email: 'earlier@example.test' } },
    },
  })
}

/** Everything in the database, to compare before and after. */
function snapshot(): string {
  const db = getDb()
  const tables = ['vault_meta', 'profiles', 'identifiers', 'brokers', 'requests', 'request_events', 'settings']
  return JSON.stringify(tables.map((table) => db.all(`SELECT * FROM ${table} ORDER BY 1`)))
}

beforeEach(async () => {
  data = useTestDataDir('actions')
  sessionToken = (
    await createVault(PASSPHRASE, { kdfParams: { N: 2 ** 14, r: 8, p: 1 } })
  ).sessionToken
  const profile = await createProfile(vault, FULL_PROFILE)
  await setActionDone(vault, 'do-not-call-register', addDays(todayIso(), -10))
  listBrokers()
  const prepare = async (brokerSlug: string, channel: string, kind = 'stop_marketing') => {
    const prepared = await prepareRequest(vault, { brokerSlug, kind, channel, today: todayIso() })
    if (!prepared.ok) throw new Error(prepared.reason)
    return prepared.id
  }
  requestId = await prepare('equifax-marketing-au', 'email')
  formRequestId = await prepare('experian-au', 'web_form')
  await staleRecipient(requestId)
  sentRequestId = await prepare('quantium-au', 'email')
  const clock = { today: todayIso(), serverToday: todayIso() }
  const sent = await markSent(vault, sentRequestId, { sentDate: addDays(todayIso(), -45) }, clock)
  if (!sent.ok) throw new Error(sent.reason)
  complaintRequestId = await prepare('cotality-au', 'email')
  await markSent(vault, complaintRequestId, { sentDate: addDays(todayIso(), -45) }, clock)
  const complaint = await prepareComplaint(vault, complaintRequestId, {}, clock)
  if (!complaint.ok) throw new Error(complaint.reason)
  await staleComplaintRecipient(complaintRequestId)
  lodgeableRequestId = await prepare('contactout-au', 'email')
  await markSent(vault, lodgeableRequestId, { sentDate: addDays(todayIso(), -90) }, clock)
  await prepareComplaint(vault, lodgeableRequestId, {}, clock)
  const complained = await markComplaintSent(vault, lodgeableRequestId, { sentDate: addDays(todayIso(), -35) }, clock)
  if (!complained.ok) throw new Error(complained.reason)
  doneRequestId = await prepare('lusha-au', 'email')
  await markSent(vault, doneRequestId, { sentDate: addDays(todayIso(), -220) }, clock)
  const done = await recordReply(vault, doneRequestId, { kind: 'completed', date: addDays(todayIso(), -200) }, clock)
  if (!done.ok) throw new Error(done.reason)
  // After the letters were written: the draft now carries a name the profile no longer gives.
  await updateProfileName(vault, profile.id, { firstName: 'Zeb', lastName: PERSONA.lastName })
  secondProfileId = (await createProfile(vault, SECOND_PROFILE, { after: 1 })).id
  // What the guided page of the web-form draft, loaded now, would send back for the details it shows.
  formDetails = detailsStamp((await webFormDisclosure(vault, (await getRequest(vault, formRequestId))!)).list)
  held = sessionPerson(sessionToken)!.mark
  revalidated.length = 0
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

describe.each(Object.keys(ACTIONS))('%s', (label) => {
  const call = () => ACTIONS[label]()

  it.each([
    ['no session cookie', undefined],
    ['a guessed session cookie', 'not-the-session-token'],
  ])('does nothing for a caller with %s', async (_what, cookie) => {
    jar.clear()
    if (cookie) jar.set(SESSION_COOKIE, cookie)
    const before = snapshot()

    const result = await call()

    // An answer, never a redirect into the app and never the data.
    if (result !== undefined) {
      const answer = result as { ok?: boolean; done?: boolean; saved?: boolean; error?: string }
      expect(answer.error).toMatch(/locked/i)
      expect(answer.ok ?? false).toBe(false)
      expect(answer.done).toBeUndefined()
      expect(answer.saved).toBeUndefined()
      expect(JSON.stringify(result)).not.toContain(PERSONA.lastName)
      expect(answer).not.toHaveProperty('recoveryKey')
    }
    expect(existsSync(getDbPath())).toBe(true)
    expect(snapshot()).toBe(before)
    expect(revalidated).toEqual([])
    // The person who does hold the session is still unlocked.
    expect(vaultStatus(sessionToken)).toBe('unlocked')
  })

  it('does nothing once the vault has locked, even with the old cookie', async () => {
    jar.set(SESSION_COOKIE, sessionToken)
    const before = snapshot()
    lockVault()

    const result = await call()

    if (result !== undefined) {
      expect((result as { error?: string }).error).toMatch(/locked/i)
    }
    expect(existsSync(getDbPath())).toBe(true)
    expect(snapshot()).toBe(before)
    expect(vaultStatus(sessionToken)).toBe('locked')
  })
})

describe('the list above', () => {
  it('names every server action in the app', () => {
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
    expect(exported.sort()).toEqual([...Object.keys(ACTIONS), ...OPEN_BY_DESIGN].sort())
  })

  it('covers every actions file under src/app', async () => {
    const { readdirSync } = await import('node:fs')
    const { join, relative } = await import('node:path')
    const root = join(process.cwd(), 'src', 'app')
    const found: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(dir, entry.name))
        else if (entry.name === 'actions.ts') found.push(relative(root, join(dir, entry.name)))
      }
    }
    walk(root)
    expect(found.sort()).toEqual(
      [
        '(app)/actions.ts',
        '(app)/brokers/actions.ts',
        '(app)/onboarding/actions.ts',
        '(app)/other-actions/actions.ts',
        '(app)/people/actions.ts',
        '(app)/profile/actions.ts',
        '(app)/requests/actions.ts',
        '(app)/settings/actions.ts',
        'setup/actions.ts',
        'unlock/actions.ts',
      ].sort()
    )
  })
})
