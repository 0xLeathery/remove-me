/**
 * The household's own actions: switching whose profile the session works
 * on, adding a person, and removing one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import { addDays, todayIso } from '@/lib/dates'
import { closeDb, getDb } from '@/lib/db'
import {
  FULL_PROFILE,
  PERSONA,
  SECOND_PERSONA,
  SECOND_PROFILE,
  SECOND_SECRETS,
  actingAs,
  containsText,
  unscoped,
} from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails } from '@/lib/db/repositories/identifiers'
import { getDoneActions, setActionDone } from '@/lib/db/repositories/one-off-actions'
import { countProfiles, createProfile, listProfiles, type Profile } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { getRequest, listRequestSummaries } from '@/lib/db/repositories/requests'
import { getActiveProfile } from '@/lib/profile/guard'
import { PERSON_CHANGED } from '@/lib/profile/mark'
import { MAX_PROFILES } from '@/lib/profile/types'
import { listBrokers } from '@/lib/registry'
import { markSent, prepareRequest } from '@/lib/requests/prepare'
import { recordReply } from '@/lib/requests/replies'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault, sessionPerson, sessionUnlockedWith, unlockVault } from '@/lib/vault/core'
import { form, jar, pageMark, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { readFileSync } from 'node:fs'
import { getDbPath } from '@/lib/db'
import { markOneOffDoneAction } from '../../other-actions/actions'
import { addPersonAction, removePersonAction, switchProfileAction } from '../actions'

const PASSPHRASE = 'correct horse battery staple'
const TODAY = todayIso()
const clock = { today: TODAY, serverToday: TODAY }

let data: TestDataDir
let sessionToken: string
let recoveryKey: string
let zebediah: Profile

/** What the wizard sends for the second person: every value as typed. */
const hers = {
  name: { firstName: SECOND_PERSONA.firstName, middleName: '', lastName: SECOND_PERSONA.lastName },
  formerNames: [],
  place: { country: 'AU', region: 'NSW' },
  addresses: [{ ...SECOND_PERSONA.address, line2: '' }],
  phones: [{ number: SECOND_PERSONA.mobile }],
  emails: [{ address: SECOND_PERSONA.email, isContact: true }],
}

beforeEach(async () => {
  data = useTestDataDir('people')
  ;({ sessionToken, recoveryKey } = await createVault(PASSPHRASE, { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }))
  jar.set(SESSION_COOKIE, sessionToken)
  listBrokers()
  zebediah = await createProfile(unscoped, FULL_PROFILE)
  revalidated.length = 0
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

const active = async () => (await getActiveProfile(unscoped))?.firstName
const mark = () => sessionPerson(sessionToken)?.mark

async function redirectOf(call: Promise<unknown>): Promise<string> {
  try {
    const state = (await call) as { error?: string }
    return `NO REDIRECT: ${state.error}`
  } catch (error) {
    return (error as Error).message
  }
}

async function prepare(profile: Profile, brokerSlug: string): Promise<string> {
  const prepared = await prepareRequest(actingAs(profile), { brokerSlug, kind: 'stop_marketing', channel: 'email', today: TODAY })
  if (!prepared.ok) throw new Error(prepared.reason)
  return prepared.id
}

describe('addPersonAction', () => {
  it('adds a second person with their own details, and makes them the active person', async () => {
    expect(await active()).toBe('Zebediah')
    const before = mark()

    expect(await addPersonAction(hers, 1, pageMark())).toEqual({ ok: true })

    const people = await listProfiles(unscoped)
    expect(people.map((profile) => [profile.firstName, profile.jurisdiction])).toEqual([
      ['Zebediah', 'AU-QLD'],
      ['Marigold', 'AU-NSW'],
    ])
    const details = await listProfileDetails(unscoped, people[1].id)
    expect(details.phones.map((phone) => phone.value)).toEqual(['+61491570157'])
    expect(details.addresses.map((address) => address.value)).toEqual(['7 Wattle Lane, Newtown NSW 2042, Australia'])
    expect(details.emails.map((email) => [email.value, email.isContactMailbox])).toEqual([['marigold.q@example.test', true]])

    // The person just entered is the one the session now works on, under a new mark.
    expect(await active()).toBe('Marigold')
    expect(mark()).not.toBe(before)
    expect(revalidated).toEqual(['/'])
  })

  it('adds nobody when the page read another number of people than the vault holds', async () => {
    // Pressed twice, or in two tabs: both read "one person".
    const results = await Promise.all([addPersonAction(hers, 1, pageMark()), addPersonAction(hers, 1, pageMark())])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.find((result) => !result.ok)).toEqual({
      ok: false,
      error: 'The people in this vault changed while you were filling this in. Nobody was added. Check Settings before you try again.',
    })
    expect(countProfiles()).toBe(2)

    for (const held of [0, 1, 3, -1, 1.5, '2', undefined, null]) {
      expect((await addPersonAction(hers, held, pageMark())).ok, String(held)).toBe(false)
    }
    expect(countProfiles()).toBe(2)
  })

  it('adds nobody to a full vault, and says how many it holds', async () => {
    for (let held = 1; held < MAX_PROFILES; held += 1) await createProfile(unscoped, SECOND_PROFILE, { after: held })
    expect(await addPersonAction(hers, MAX_PROFILES, pageMark())).toEqual({
      ok: false,
      error: 'This vault already holds 8 people, which is the most it takes.',
    })
    expect(countProfiles()).toBe(MAX_PROFILES)
    expect(await active()).toBe('Zebediah')
  })

  it('does not stand in for the first-run wizard: an empty vault gets nobody this way', async () => {
    getDb().run('DELETE FROM identifiers')
    getDb().run('DELETE FROM profiles')
    expect((await addPersonAction(hers, 0, pageMark())).ok).toBe(false)
    expect(countProfiles()).toBe(0)
  })

  it('checks the entries like the wizard does, and saves nothing that fails', async () => {
    const result = await addPersonAction({ ...hers, addresses: [{ ...hers.addresses[0], postcode: '20422' }] }, 1, pageMark())
    expect(result).toMatchObject({ ok: false, fieldErrors: { 'addresses.0.postcode': 'An Australian postcode has four digits' } })
    expect(countProfiles()).toBe(1)
    expect(await active()).toBe('Zebediah')
  })
})

describe('switchProfileAction', () => {
  let marigold: Profile

  beforeEach(async () => {
    marigold = await createProfile(unscoped, SECOND_PROFILE, { after: 1 })
  })

  it('makes the chosen person the active one and goes to the same kind of page, with no ID in its address', async () => {
    expect(await active()).toBe('Zebediah')
    const before = mark()

    expect(await redirectOf(switchProfileAction({}, form({ profile: marigold.id, from: 'requests' })))).toBe('REDIRECT:/requests')
    expect(await active()).toBe('Marigold')
    expect(mark()).not.toBe(before)
    // Every page is read afresh: none may show the other person from a cache.
    expect(revalidated).toEqual(['/'])

    for (const [from, to] of [
      ['dashboard', '/dashboard'],
      ['brokers', '/brokers'],
      ['other-actions', '/other-actions'],
      ['profile', '/profile'],
      ['settings', '/settings'],
      ['people', '/settings'],
      ['', '/dashboard'],
      ['nowhere', '/dashboard'],
      ['//example.test/', '/dashboard'],
      // Names every object has are not sections.
      ['constructor', '/dashboard'],
      ['__proto__', '/dashboard'],
      ['toString', '/dashboard'],
      ['hasOwnProperty', '/dashboard'],
      [`requests/${marigold.id}`, '/dashboard'],
    ]) {
      expect(await redirectOf(switchProfileAction({}, form({ profile: zebediah.id, from }))), from).toBe(`REDIRECT:${to}`)
    }
    expect(await active()).toBe('Zebediah')
  })

  it('changes nothing, and keeps the mark, when the person chosen is the one already shown', async () => {
    // Nobody was chosen yet: the first person is shown, and "switching" to him is no switch.
    const before = mark()
    expect(await redirectOf(switchProfileAction({}, form({ profile: zebediah.id, from: 'profile' })))).toBe('REDIRECT:/profile')
    expect(mark()).toBe(before)

    // The same once someone was chosen: other tabs showing her keep their pages and what is typed in them.
    await redirectOf(switchProfileAction({}, form({ profile: marigold.id, from: 'profile' })))
    const hers = mark()
    expect(hers).not.toBe(before)
    expect(await redirectOf(switchProfileAction({}, form({ profile: marigold.id, from: 'requests' })))).toBe('REDIRECT:/requests')
    expect(mark()).toBe(hers)
    expect(await active()).toBe('Marigold')
  })

  it('opens a request of the person switched to when the row followed names one', async () => {
    const hisRequest = await prepare(zebediah, 'equifax-marketing-au')
    const herRequest = await prepare(marigold, 'quantium-au')

    expect(await redirectOf(switchProfileAction({}, form({ profile: marigold.id, request: herRequest })))).toBe(
      `REDIRECT:/requests/${herRequest}`
    )
    expect(await active()).toBe('Marigold')

    // A request that is not that person's is not opened, and is not said to exist.
    expect(await redirectOf(switchProfileAction({}, form({ profile: marigold.id, request: hisRequest })))).toBe(
      'REDIRECT:/requests'
    )
    expect(await redirectOf(switchProfileAction({}, form({ profile: marigold.id, request: 'no-such-request' })))).toBe(
      'REDIRECT:/requests'
    )
    expect(await active()).toBe('Marigold')
  })

  it('changes nothing for someone who is not in the vault', async () => {
    const before = mark()
    for (const profile of ['', 'no-such-profile', `${marigold.id}x`]) {
      expect(await switchProfileAction({}, form({ profile, from: 'requests' }))).toEqual({
        error: 'That person is not in this vault. Reload the page to see who is.',
      })
    }
    expect(await active()).toBe('Zebediah')
    expect(mark()).toBe(before)
    expect(revalidated).toEqual([])
  })

  it('writes the choice to no file and no cookie', async () => {
    await redirectOf(switchProfileAction({}, form({ profile: marigold.id, from: 'dashboard' })))
    expect([...jar.keys()]).toEqual([SESSION_COOKIE])
    expect(jar.get(SESSION_COOKIE)).toBe(sessionToken)
    // Her ID is in the file as the key of her rows, and nowhere as "the active one".
    const settings = getDb().all<{ key: string }>('SELECT key FROM settings')
    expect(settings.map((row) => row.key)).toEqual(['recovery_key_pending'])
    closeDb()
    expect(readFileSync(getDbPath()).toString('latin1')).not.toContain(mark()!)
  })
})

describe('switchProfileAction and a person whose name cannot be read', () => {
  it('switches to them and away from them like anyone else', async () => {
    const marigold = await createProfile(unscoped, SECOND_PROFILE, { after: 1 })
    const { sealed } = getDb().get<{ sealed: string }>('SELECT sealed FROM profiles WHERE id = ?', marigold.id)!
    const at = sealed.length - 20
    getDb().run(
      'UPDATE profiles SET sealed = ? WHERE id = ?',
      sealed.slice(0, at) + (sealed[at] === 'A' ? 'B' : 'A') + sealed.slice(at + 1),
      marigold.id
    )

    expect(await redirectOf(switchProfileAction({}, form({ profile: marigold.id, from: 'profile' })))).toBe('REDIRECT:/profile')
    expect(sessionPerson(sessionToken)?.profileId).toBe(marigold.id)
    expect(await redirectOf(switchProfileAction({}, form({ profile: zebediah.id, from: 'requests' })))).toBe('REDIRECT:/requests')
    expect(await active()).toBe('Zebediah')
  })
})

describe('removePersonAction', () => {
  let marigold: Profile
  let hisRequest: string
  let herRequest: string
  let herDraft: string

  beforeEach(async () => {
    marigold = await createProfile(unscoped, SECOND_PROFILE, { after: 1 })
    hisRequest = await prepare(zebediah, 'equifax-marketing-au')
    await markSent(actingAs(zebediah), hisRequest, { sentDate: addDays(TODAY, -5) }, clock)
    await setActionDone(actingAs(zebediah), 'do-not-call-register', addDays(TODAY, -10))

    herRequest = await prepare(marigold, 'quantium-au')
    await markSent(actingAs(marigold), herRequest, { sentDate: addDays(TODAY, -5) }, clock)
    await recordReply(actingAs(marigold), herRequest, { kind: 'acknowledged', date: TODAY, note: 'A note of hers' }, clock)
    herDraft = await prepare(marigold, 'equifax-marketing-au')
    await setActionDone(actingAs(marigold), 'do-not-call-register', addDays(TODAY, -2))
    await redirectOf(switchProfileAction({}, form({ profile: marigold.id, from: 'profile' })))
    revalidated.length = 0
  })

  const rowsOf = (profileId: string) => {
    const db = getDb()
    return JSON.stringify([
      db.all('SELECT * FROM profiles WHERE id = ?', profileId),
      db.all('SELECT * FROM identifiers WHERE profile_id = ? ORDER BY id', profileId),
      db.all('SELECT * FROM requests WHERE profile_id = ? ORDER BY id', profileId),
      db.all(
        'SELECT e.* FROM request_events e JOIN requests r ON r.id = e.request_id WHERE r.profile_id = ? ORDER BY e.id',
        profileId
      ),
      db.all('SELECT * FROM settings WHERE key = ?', `one_off_actions:${profileId}`),
    ])
  }

  it('removes the active person and everything of theirs once their first name is typed, and nothing of anyone else', async () => {
    expect(await active()).toBe('Marigold')
    const his = rowsOf(zebediah.id)
    const herRef = (await getRequest(actingAs(marigold), herRequest))!.refToken
    const before = mark()

    expect(await redirectOf(removePersonAction({}, form({ firstName: ' marigold ', passphrase: PASSPHRASE })))).toBe('REDIRECT:/dashboard')

    // Her profile, details, requests, their history and her one-off record are gone.
    expect(rowsOf(marigold.id)).toBe('[[],[],[],[],[]]')
    expect(getDb().all('SELECT id FROM request_events WHERE request_id IN (?, ?)', herRequest, herDraft)).toEqual([])
    // His are exactly as they were.
    expect(rowsOf(zebediah.id)).toBe(his)
    expect(listRequestSummaries(actingAs(zebediah)).map((request) => request.id)).toEqual([hisRequest])
    expect(await listRequestEvents(actingAs(zebediah), hisRequest)).toHaveLength(2)
    expect(await getDoneActions(actingAs(zebediah))).toEqual({ 'do-not-call-register': { doneOn: addDays(TODAY, -10) } })

    // The session goes back to the first person, and every page is read afresh.
    expect(await active()).toBe('Zebediah')
    expect(mark()).not.toBe(before)
    expect(revalidated).toEqual(['/'])

    // Nothing of hers is left in the file, not even in the space her rows took.
    closeDb()
    const bytes = readFileSync(getDbPath())
    for (const gone of [marigold.id, herRequest, herDraft, herRef, ...SECOND_SECRETS]) {
      expect(containsText(bytes, gone), gone).toBe(false)
    }
    expect(containsText(bytes, zebediah.id)).toBe(true)
  })

  it('removes nobody when the name typed is not the active person’s first name', async () => {
    const everything = () => JSON.stringify(['profiles', 'identifiers', 'requests', 'request_events', 'settings'].map((table) => getDb().all(`SELECT * FROM ${table} ORDER BY 1`)))
    const before = everything()
    // The other person's name, her last name, her full name, nothing.
    for (const typed of ['Zebediah', 'Quartermaine', 'Marigold Quartermaine', 'Mari', '', '   ']) {
      expect(await removePersonAction({}, form({ firstName: typed, passphrase: PASSPHRASE })), typed).toEqual({
        error: 'Type their first name to confirm.',
      })
    }
    expect(await removePersonAction({}, new FormData())).toMatchObject({ error: expect.any(String) })
    expect(everything()).toBe(before)
    expect(await active()).toBe('Marigold')
    expect(revalidated).toEqual([])
  })

  it('removes nobody without the vault’s passphrase, however right the name is', async () => {
    const everything = () => JSON.stringify(['profiles', 'identifiers', 'requests', 'request_events', 'settings', 'vault_meta'].map((table) => getDb().all(`SELECT * FROM ${table} ORDER BY 1`)))
    const before = everything()
    const marked = mark()

    // A wrong one, in several ways; the recovery key is not the passphrase.
    for (const passphrase of ['wombat lantern harbour 73', PASSPHRASE.toUpperCase(), `${PASSPHRASE}x`, 'Marigold', recoveryKey]) {
      expect(await removePersonAction({}, form({ firstName: 'Marigold', passphrase })), passphrase.slice(0, 12)).toEqual({
        error: 'That passphrase is not right. Nobody was removed.',
      })
    }
    // None at all, or sent as something else.
    for (const fields of [{}, { passphrase: '' }, { current: PASSPHRASE }, { recoveryKey }, { secret: PASSPHRASE }] as Record<string, string>[]) {
      expect(await removePersonAction({}, form({ firstName: 'Marigold', ...fields })), JSON.stringify(Object.keys(fields))).toEqual({
        error: 'Enter the vault’s passphrase to confirm.',
      })
    }

    expect(everything()).toBe(before)
    expect(countProfiles()).toBe(2)
    expect(await active()).toBe('Marigold')
    expect(mark()).toBe(marked)
    expect(revalidated).toEqual([])

    // And with it, she is removed.
    expect(await redirectOf(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE })))).toBe('REDIRECT:/dashboard')
    expect(countProfiles()).toBe(1)
  })

  it('says the name is wrong before it tries the passphrase, right or wrong', async () => {
    for (const passphrase of [PASSPHRASE, 'not it']) {
      expect(await removePersonAction({}, form({ firstName: 'Zebediah', passphrase }))).toEqual({
        error: 'Type their first name to confirm.',
      })
    }
    expect(countProfiles()).toBe(2)
  })

  it('asks a session that was unlocked with the recovery key for that key, and takes nothing else', async () => {
    // The person forgot the passphrase and got in with the recovery key.
    lockVault()
    sessionToken = (await unlockVault({ recoveryKey }))!.sessionToken
    jar.set(SESSION_COOKIE, sessionToken)
    await redirectOf(switchProfileAction({}, form({ profile: marigold.id, from: 'profile' })))
    revalidated.length = 0
    expect(await active()).toBe('Marigold')
    const everything = () => JSON.stringify(['profiles', 'identifiers', 'requests', 'request_events', 'settings', 'vault_meta'].map((table) => getDb().all(`SELECT * FROM ${table} ORDER BY 1`)))
    const before = everything()

    // The passphrase is not asked for, and is not looked at when it is sent, right or not.
    for (const fields of [{}, { passphrase: PASSPHRASE }, { recoveryKey: '' }] as Record<string, string>[]) {
      expect(await removePersonAction({}, form({ firstName: 'Marigold', ...fields })), JSON.stringify(Object.keys(fields))).toEqual({
        error: 'Enter your recovery key to confirm.',
      })
    }
    for (const key of ['AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', PASSPHRASE, recoveryKey.slice(0, -1)]) {
      expect(await removePersonAction({}, form({ firstName: 'Marigold', recoveryKey: key, passphrase: PASSPHRASE }))).toEqual({
        error: 'That recovery key is not right. Nobody was removed.',
      })
    }
    expect(everything()).toBe(before)
    expect(revalidated).toEqual([])

    expect(await redirectOf(removePersonAction({}, form({ firstName: 'Marigold', recoveryKey })))).toBe('REDIRECT:/dashboard')
    expect((await listProfiles(unscoped)).map((profile) => profile.firstName)).toEqual(['Zebediah'])
    // Still the same session, unlocked the same way.
    expect(sessionUnlockedWith(sessionToken)).toBe('recovery_key')
  })

  it('tells two people with the same first name apart by the page, not by the name', async () => {
    // A third person, also called Zebediah. She is removed first so that the two namesakes are left.
    const namesake = await createProfile(unscoped, { ...SECOND_PROFILE, name: { ...SECOND_PROFILE.name, firstName: 'Zebediah' } }, { after: 2 })
    await redirectOf(switchProfileAction({}, form({ profile: namesake.id, from: 'profile' })))
    const first = rowsOf(zebediah.id)

    expect(await redirectOf(removePersonAction({}, form({ firstName: 'Zebediah', passphrase: PASSPHRASE })))).toBe('REDIRECT:/dashboard')
    // The one whose page it was is gone; the first Zebediah is untouched.
    expect((await listProfiles(unscoped)).map((profile) => profile.id)).toEqual([zebediah.id, marigold.id])
    expect(rowsOf(zebediah.id)).toBe(first)
  })

  it('writes nothing of the passphrase or the recovery key to the log or the file', async () => {
    const said: string[] = []
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void said.push(args.map(String).join(' ')))
    )
    try {
      const wrong = 'wombat lantern harbour 73'
      await removePersonAction({}, form({ firstName: 'Marigold', passphrase: wrong }))
      await redirectOf(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE })))
      expect(said.join('\n')).not.toContain(wrong)
      expect(said.join('\n')).not.toContain(PASSPHRASE)
      closeDb()
      const bytes = readFileSync(getDbPath())
      expect(containsText(bytes, wrong)).toBe(false)
      expect(containsText(bytes, PASSPHRASE)).toBe(false)
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  it('removes nobody from a page that was rendered for someone else, whatever name is typed', async () => {
    const everything = () => JSON.stringify(['profiles', 'identifiers', 'requests', 'request_events', 'settings'].map((table) => getDb().all(`SELECT * FROM ${table} ORDER BY 1`)))
    const hersPage = mark()!
    // The session moves on to him. A tab still showing her profile page has "Marigold" typed, and one of his has "Zebediah".
    await redirectOf(switchProfileAction({}, form({ profile: zebediah.id, from: 'profile' })))
    revalidated.length = 0
    const before = everything()

    for (const firstName of ['Marigold', 'Zebediah']) {
      for (const person of [hersPage, false] as const) {
        expect(await removePersonAction({}, form({ firstName, passphrase: PASSPHRASE }, { person })), firstName).toEqual({ error: PERSON_CHANGED })
      }
    }
    expect(everything()).toBe(before)
    expect(countProfiles()).toBe(2)
    expect(await active()).toBe('Zebediah')
    expect(revalidated).toEqual([])
  })

  it('leaves the others’ records alone when a mark of the removed person arrives with, or after, the removal', async () => {
    const hersPage = mark()!
    const his = rowsOf(zebediah.id)
    const done = () => markOneOffDoneAction({}, form({ action: 'do-not-call-register', date: TODAY, today: TODAY }, { person: hersPage }))

    // In the same moment, from another tab of hers: whichever lands first, nothing of his changes
    // and no record is left for someone who is not in the vault.
    const [removed, marked] = await Promise.all([redirectOf(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE }))), done()])
    expect(removed).toBe('REDIRECT:/dashboard')
    expect(marked.saved === true || typeof marked.error === 'string').toBe(true)
    expect(rowsOf(zebediah.id)).toBe(his)
    expect(rowsOf(marigold.id)).toBe('[[],[],[],[],[]]')

    // And afterwards: her page's mark is nobody's now. It is not recorded for the person who is left.
    expect(await done()).toEqual({ error: PERSON_CHANGED })
    expect(rowsOf(zebediah.id)).toBe(his)
    expect(getDb().all("SELECT key FROM settings WHERE key LIKE 'one_off_actions:%'")).toEqual([
      { key: `one_off_actions:${zebediah.id}` },
    ])
  })

  it('takes no ID: only the person the session works on can be removed', async () => {
    // A form that names him while she is active removes nobody (his name is not hers).
    const result = await removePersonAction({}, form({ firstName: 'Zebediah', passphrase: PASSPHRASE, profile: zebediah.id, id: zebediah.id }))
    expect(result).toMatchObject({ error: expect.any(String) })
    expect(countProfiles()).toBe(2)
    // And with her name, it is she who goes, whatever else the form carries.
    expect(
      await redirectOf(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE, profile: zebediah.id, id: zebediah.id })))
    ).toBe('REDIRECT:/dashboard')
    expect((await listProfiles(unscoped)).map((profile) => profile.id)).toEqual([zebediah.id])
  })

  it('never removes the last person', async () => {
    expect(await redirectOf(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE })))).toBe('REDIRECT:/dashboard')
    const his = rowsOf(zebediah.id)
    expect(await removePersonAction({}, form({ firstName: 'Zebediah', passphrase: PASSPHRASE }))).toEqual({
      error: 'This is the only person in the vault, so they cannot be removed. To remove everything, use “Delete everything” in Settings.',
    })
    expect(rowsOf(zebediah.id)).toBe(his)
    expect(countProfiles()).toBe(1)
  })

  it('removes one person when it is pressed twice at the same moment, and then nobody else', async () => {
    const results = await Promise.all([
      redirectOf(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE }))),
      redirectOf(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE }))),
    ])
    expect(results.filter((result) => result === 'REDIRECT:/dashboard')).toHaveLength(1)
    expect((await listProfiles(unscoped)).map((profile) => profile.firstName)).toEqual([PERSONA.firstName])
  })

  it('removes all of it or none of it', async () => {
    // A write that fails part-way: her requests cannot be removed while this trigger stands.
    getDb().exec(`CREATE TEMP TRIGGER stop_removal BEFORE DELETE ON requests BEGIN SELECT RAISE(ABORT, 'stopped'); END`)
    const before = rowsOf(marigold.id)
    await expect(removePersonAction({}, form({ firstName: 'Marigold', passphrase: PASSPHRASE }))).rejects.toThrow('stopped')
    expect(rowsOf(marigold.id)).toBe(before)
    expect(await active()).toBe('Marigold')
    getDb().exec('DROP TRIGGER stop_removal')
  })
})
