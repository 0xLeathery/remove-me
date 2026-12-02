/**
 * The guards for the active person, and the person mark they check.
 *
 * A page is rendered with the mark of the person it shows; an action is
 * given the mark its form sent. The action guard answers with that
 * person's handle only while the mark is the session's own: after a
 * switch, or once that person has been removed, it refuses, and never
 * gives the handle of whoever is active now.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)

import { closeDb, getDb } from '@/lib/db'
import { FULL_PROFILE, SECOND_PROFILE, actingAs, unscoped } from '@/lib/db/repositories/__tests__/helpers'
import { createProfile, listPeople, removeProfile, type Profile } from '@/lib/db/repositories/profiles'
import { SESSION_COOKIE } from '@/lib/vault'
import { chooseSessionPerson, createVault, lockVault, sessionPerson } from '@/lib/vault/core'
import { form, jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import {
  getShownPerson,
  requireMarkForAction,
  requirePersonMark,
  requireProfile,
  requireProfileForAction,
} from '../guard'
import { PERSON_CHANGED, PERSON_FIELD, isPersonChanged } from '../mark'
import { UNREADABLE_NAME, UNREADABLE_PERSON, shownName } from '../types'

let data: TestDataDir
let sessionToken: string
let zebediah: Profile
let marigold: Profile

const mark = () => sessionPerson(sessionToken)!.mark
const REFUSED = { ok: false, reason: 'other_person', error: PERSON_CHANGED }

beforeEach(async () => {
  data = useTestDataDir('guard')
  sessionToken = (await createVault('correct horse battery staple', { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }))
    .sessionToken
  jar.set(SESSION_COOKIE, sessionToken)
  zebediah = await createProfile(unscoped, FULL_PROFILE)
  marigold = await createProfile(unscoped, SECOND_PROFILE, { after: 1 })
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

describe('a page’s guard', () => {
  it('gives the active person together with the session’s mark', async () => {
    const shown = await requireProfile()
    expect(shown.profile.id).toBe(zebediah.id)
    expect(shown.vault.profileId).toBe(zebediah.id)
    expect(shown.mark).toBe(mark())

    chooseSessionPerson(sessionToken, marigold.id)
    const next = await requireProfile()
    expect(next.profile.id).toBe(marigold.id)
    expect(next.mark).toBe(mark())
    expect(next.mark).not.toBe(shown.mark)
  })

  it('settles who the first profile is under the mark it gives, without a new mark', async () => {
    const before = sessionPerson(sessionToken)!
    expect(before.profileId).toBeNull()

    const shown = await getShownPerson(unscoped)

    expect(shown).toMatchObject({ profile: { id: zebediah.id }, mark: before.mark })
    expect(sessionPerson(sessionToken)).toEqual({ profileId: zebediah.id, mark: before.mark })
  })

  it('gives the mark to a page of the household that shows no one person', async () => {
    expect((await requirePersonMark()).mark).toBe(mark())
  })

  it('shows the first person left when the chosen one is gone, under a mark no write is accepted with', async () => {
    chooseSessionPerson(sessionToken, marigold.id)
    const held = mark()
    // Removed, and the session has not yet been moved on (the moment between the two).
    expect(removeProfile(actingAs(marigold))).toBe('removed')

    const shown = await requireProfile()
    expect(shown.profile.id).toBe(zebediah.id)
    expect(shown.mark).toBe(held)
    expect(await requireProfileForAction(shown.mark)).toEqual(REFUSED)
  })
})

describe('an action’s guard', () => {
  it('answers with the active person’s handle when the page’s mark is the session’s', async () => {
    const guard = await requireProfileForAction(mark())
    expect(guard).toMatchObject({ ok: true, profile: { id: zebediah.id } })
    expect(guard.ok && guard.vault.profileId).toBe(zebediah.id)
  })

  it('reads the mark from the form’s field', async () => {
    const guard = await requireProfileForAction(form({ [PERSON_FIELD]: mark(), id: 'anything' }, { person: false }))
    expect(guard).toMatchObject({ ok: true, profile: { id: zebediah.id } })
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty string', ''],
    ['a number', 7],
    ['a list holding the mark', 'LIST'],
    ['a form without the field', 'FORM'],
    ['a form with an empty field', 'EMPTY_FORM'],
    ['a form with a file in the field', 'FILE_FORM'],
    ['a made-up mark', 'not-the-mark'],
  ])('refuses %s', async (_label, value) => {
    const fileForm = new FormData()
    fileForm.set(PERSON_FIELD, new Blob([mark()]))
    const presented =
      value === 'LIST'
        ? [mark()]
        : value === 'FORM'
          ? form({ id: 'anything' }, { person: false })
          : value === 'EMPTY_FORM'
            ? form({ [PERSON_FIELD]: '' }, { person: false })
            : value === 'FILE_FORM'
              ? fileForm
              : value

    const guard = await requireProfileForAction(presented)

    expect(guard).toEqual(REFUSED)
    expect(isPersonChanged(guard.ok ? null : guard)).toBe(true)
    expect(await requireMarkForAction(presented)).toEqual(REFUSED)
  })

  it('refuses the mark of the person before, after a switch, and never gives the other person’s handle', async () => {
    const his = mark()
    chooseSessionPerson(sessionToken, marigold.id)

    expect(await requireProfileForAction(his)).toEqual(REFUSED)
    expect(await requireMarkForAction(his)).toEqual(REFUSED)
    // A page rendered for her is accepted, and it is her handle.
    expect(await requireProfileForAction(mark())).toMatchObject({ ok: true, profile: { id: marigold.id } })

    // Back to him: a new mark again. The first one is not his any more either.
    chooseSessionPerson(sessionToken, zebediah.id)
    expect(await requireProfileForAction(his)).toEqual(REFUSED)
  })

  it('still accepts a page’s mark after a “switch” to the person already shown', async () => {
    await requireProfile()
    const his = mark()
    chooseSessionPerson(sessionToken, zebediah.id)
    expect(await requireProfileForAction(his)).toMatchObject({ ok: true, profile: { id: zebediah.id } })
  })

  it('refuses a mark whose person has been removed, instead of giving the first person left', async () => {
    // He is the first profile and nobody was chosen: his page settles the mark on him.
    const shown = await requireProfile()
    expect(shown.profile.id).toBe(zebediah.id)
    // Removed, and the session has not yet been moved on.
    expect(removeProfile(actingAs(zebediah))).toBe('removed')

    // Marigold is the first profile now. The mark was his, and is nobody's.
    expect(await requireProfileForAction(shown.mark)).toEqual(REFUSED)
  })

  it('settles the first profile itself when no page has yet', async () => {
    const guard = await requireProfileForAction(mark())
    expect(guard).toMatchObject({ ok: true, profile: { id: zebediah.id } })
    expect(sessionPerson(sessionToken)!.profileId).toBe(zebediah.id)
  })

  it('answers “locked” before anything about the mark', async () => {
    const held = mark()
    lockVault()
    expect(await requireProfileForAction(held)).toMatchObject({ ok: false, reason: 'locked' })
    expect(await requireMarkForAction(held)).toMatchObject({ ok: false, reason: 'locked' })
    jar.clear()
    expect(await requireProfileForAction(held)).toMatchObject({ ok: false, reason: 'locked' })
  })
})

describe('a vault with no profile yet', () => {
  beforeEach(() => {
    expect(removeProfile(actingAs(marigold))).toBe('removed')
    chooseSessionPerson(sessionToken, null)
  })

  it('lets the first-run form through with the page’s mark, and nothing through without it', async () => {
    // (The last profile cannot be removed through the app; the table is emptied here to be a vault before onboarding.)
    const { getDb } = await import('@/lib/db')
    getDb().run('DELETE FROM identifiers')
    getDb().run('DELETE FROM profiles')

    expect(await requireMarkForAction(mark())).toMatchObject({ ok: true })
    expect(await requireMarkForAction(undefined)).toEqual(REFUSED)
    expect(await requireProfileForAction(mark())).toMatchObject({ ok: false, reason: 'no_profile' })
    expect(await requireProfileForAction('not-the-mark')).toEqual(REFUSED)
    await expect(requireProfile()).rejects.toThrow('REDIRECT:/onboarding')
  })
})

describe('a person whose name cannot be read', () => {
  /** What a bad disk, or another program, does to one stored name: the sealed value no longer opens. */
  function damageName(profile: Profile): void {
    const { sealed } = getDb().get<{ sealed: string }>('SELECT sealed FROM profiles WHERE id = ?', profile.id)!
    const at = sealed.length - 20
    const damaged = sealed.slice(0, at) + (sealed[at] === 'A' ? 'B' : 'A') + sealed.slice(at + 1)
    getDb().run('UPDATE profiles SET sealed = ? WHERE id = ?', damaged, profile.id)
  }

  async function redirectOf(call: Promise<unknown>): Promise<string> {
    try {
      await call
      return 'NO REDIRECT'
    } catch (error) {
      return (error as Error).message
    }
  }

  it('is listed without a name, and nobody else’s listing is lost with it', async () => {
    damageName(marigold)
    expect(await listPeople(unscoped)).toEqual([
      { id: zebediah.id, jurisdiction: 'AU-QLD', firstName: 'Zebediah' },
      { id: marigold.id, jurisdiction: 'AU-NSW', firstName: null },
    ])
    expect(shownName(null)).toBe('A person whose name cannot be read')
    expect(shownName(null)).toBe(UNREADABLE_NAME)
    expect(shownName('Zebediah')).toBe('Zebediah')
  })

  it('does not stop the pages and actions of the person who is shown', async () => {
    damageName(marigold)
    const shown = await requireProfile()
    expect(shown.profile.id).toBe(zebediah.id)
    expect(await getShownPerson(unscoped)).toMatchObject({ profile: { id: zebediah.id }, activeId: zebediah.id, mark: mark() })
    expect(await requireProfileForAction(mark())).toMatchObject({ ok: true, profile: { id: zebediah.id } })
  })

  it('can be switched to: a page says whose name cannot be read, and an action writes nothing', async () => {
    damageName(marigold)
    chooseSessionPerson(sessionToken, marigold.id)

    // Who is shown is known, by ID; their profile is not given.
    expect(await getShownPerson(unscoped)).toEqual({ profile: null, activeId: marigold.id, mark: mark() })
    // A page goes to the notice, not to the first-run wizard and not to an error page.
    expect(await redirectOf(requireProfile())).toBe('REDIRECT:/people/unreadable')
    // An action answers, and is not given anybody's handle: not hers, and not the first person's.
    expect(await requireProfileForAction(mark())).toEqual({ ok: false, reason: 'unreadable_person', error: UNREADABLE_PERSON })
    expect(UNREADABLE_PERSON).toBe('This person’s name cannot be read, so nothing was saved.')
    // The household's own pages still get their mark.
    expect(await requirePersonMark()).toMatchObject({ mark: mark() })
  })

  it('is who the session starts with when they were the first person created, and the others can still be reached', async () => {
    damageName(zebediah)
    expect(await getShownPerson(unscoped)).toEqual({ profile: null, activeId: zebediah.id, mark: mark() })
    expect(await redirectOf(requireProfile())).toBe('REDIRECT:/people/unreadable')

    chooseSessionPerson(sessionToken, marigold.id)
    expect((await requireProfile()).profile.id).toBe(marigold.id)
    expect(await requireProfileForAction(mark())).toMatchObject({ ok: true, profile: { id: marigold.id } })
  })

  it('still lets any other fault through as a fault', async () => {
    getDb().exec('ALTER TABLE profiles RENAME TO profiles_gone')
    try {
      await expect(getShownPerson(unscoped)).rejects.toThrow()
    } finally {
      getDb().exec('ALTER TABLE profiles_gone RENAME TO profiles')
    }
  })
})
