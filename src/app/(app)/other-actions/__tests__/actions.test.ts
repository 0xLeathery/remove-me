import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import { addDays, todayIso } from '@/lib/dates'
import { closeDb, getDb, getDbPath } from '@/lib/db'
import { MINIMAL_PROFILE, containsText, vault } from '@/lib/db/repositories/__tests__/helpers'
import { getDoneActions } from '@/lib/db/repositories/one-off-actions'
import { createProfile, type Profile } from '@/lib/db/repositories/profiles'
import { listOneOffActions } from '@/lib/one-off-actions'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault, unlockVault } from '@/lib/vault/core'
import { form, jar, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { clearOneOffDoneAction, markOneOffDoneAction } from '../actions'

let data: TestDataDir
let profile: Profile

const TODAY = todayIso()
const PASSPHRASE = 'correct horse battery staple'
const REGISTER = 'do-not-call-register'
const done = (fields: Record<string, string> = {}) => form({ action: REGISTER, date: TODAY, today: TODAY, ...fields })

beforeEach(async () => {
  data = useTestDataDir('one-off-actions')
  const { sessionToken } = await createVault(PASSPHRASE, { kdfParams: { N: 2 ** 14, r: 8, p: 1 } })
  jar.set(SESSION_COOKIE, sessionToken)
  profile = await createProfile(vault, MINIMAL_PROFILE)
  revalidated.length = 0
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

describe('listOneOffActions', () => {
  it('lists the actions of the profile\'s country from the rule pack, not yet done', async () => {
    const actions = await listOneOffActions(vault, profile)
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({
      doneOn: null,
      action: {
        id: REGISTER,
        title: 'Do Not Call Register',
        link: 'https://www.donotcall.gov.au/consumers/register-your-numbers',
        source_url: 'https://www.donotcall.gov.au/about/about-the-do-not-call-register',
        read_on: '2026-12-01',
      },
    })
  })

  it('has none for a country without a rule pack', async () => {
    expect(await listOneOffActions(vault, { ...profile, jurisdiction: 'NZ' })).toEqual([])
  })
})

describe('markOneOffDoneAction', () => {
  it('records the day, sealed, and shows it again after the vault was locked and unlocked', async () => {
    // A day that no timestamp of this run can hold. The file's own timestamps
    // are in UTC, so "yesterday" where the tests run is, for part of every
    // day, the date they carry: the check below then found it and failed.
    const theDay = addDays(TODAY, -40)
    expect(await markOneOffDoneAction({}, done({ date: theDay }))).toEqual({ saved: true })
    expect(await listOneOffActions(vault, profile)).toMatchObject([{ doneOn: theDay }])
    expect(revalidated).toContain('/other-actions')

    // One row, and nothing in it or in the file says which action or when.
    const rows = getDb().all<{ key: string; value: string | null; sealed: string }>(
      "SELECT key, value, sealed FROM settings WHERE key LIKE 'one_off_actions:%'"
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ key: `one_off_actions:${profile.id}`, value: null })
    expect(rows[0].sealed).toMatch(/^s1\./)

    // As after a restart: the key is gone from memory and the file is reopened.
    lockVault()
    closeDb()
    const bytes = readFileSync(getDbPath())
    for (const secret of [REGISTER, 'do-not-call', theDay]) {
      expect(containsText(bytes, secret), secret).toBe(false)
    }
    expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()
    expect(await getDoneActions(vault)).toEqual({ [REGISTER]: { doneOn: theDay } })
  })

  it('takes a later date in place of the first', async () => {
    await markOneOffDoneAction({}, done({ date: addDays(TODAY, -30) }))
    await markOneOffDoneAction({}, done({ date: addDays(TODAY, -3) }))
    expect(await getDoneActions(vault)).toEqual({ [REGISTER]: { doneOn: addDays(TODAY, -3) } })
  })

  it('accepts a date long ago, and refuses the future and what is not a date', async () => {
    expect(await markOneOffDoneAction({}, done({ date: '2012-03-04' }))).toEqual({ saved: true })
    expect((await markOneOffDoneAction({}, done({ date: addDays(TODAY, 2) }))).error).toMatch(/future/i)
    expect((await markOneOffDoneAction({}, done({ date: '' }))).error).toMatch(/enter the date/i)
    expect((await markOneOffDoneAction({}, done({ date: '4 March' }))).error).toMatch(/enter the date/i)
    expect(await getDoneActions(vault)).toEqual({ [REGISTER]: { doneOn: '2012-03-04' } })
  })

  it('knows only the actions of the rule pack', async () => {
    expect((await markOneOffDoneAction({}, done({ action: 'made-up-action' }))).error).toMatch(/not one this app lists/i)
    expect((await markOneOffDoneAction({}, done({ action: '' }))).error).toMatch(/not one this app lists/i)
    expect((await markOneOffDoneAction({}, done({ today: addDays(TODAY, 5) }))).error).toMatch(/date on this device/i)
    expect(await getDoneActions(vault)).toEqual({})
    expect(getDb().all("SELECT key FROM settings WHERE key LIKE 'one_off_actions:%'")).toEqual([])
  })
})

describe('clearOneOffDoneAction', () => {
  it('takes the mark off again, and leaves no row behind when nothing is marked', async () => {
    await markOneOffDoneAction({}, done())
    expect(await clearOneOffDoneAction({}, form({ action: REGISTER }))).toEqual({ saved: true })
    expect(await listOneOffActions(vault, profile)).toMatchObject([{ doneOn: null }])
    expect(getDb().all("SELECT key FROM settings WHERE key LIKE 'one_off_actions:%'")).toEqual([])
  })

  it('does nothing for an action that is not marked or not listed', async () => {
    expect(await clearOneOffDoneAction({}, form({ action: REGISTER }))).toEqual({ saved: true })
    expect((await clearOneOffDoneAction({}, form({ action: 'made-up-action' }))).error).toMatch(/not one this app lists/i)
  })
})
