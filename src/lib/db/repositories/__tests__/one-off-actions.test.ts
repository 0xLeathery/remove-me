import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/lib/db'
import { getDoneActions, setActionDone } from '../one-off-actions'
import { createProfile } from "../profiles"
import { MINIMAL_PROFILE, containsText, createTestVault, vault, type TestVault } from './helpers'

let test: TestVault
let profileId: string

beforeEach(async () => {
  test = await createTestVault()
  profileId = (await createProfile(vault, MINIMAL_PROFILE)).id
})

afterEach(() => {
  test.cleanup()
})

const rows = () => getDb().all<{ key: string; value: string | null; sealed: string | null }>("SELECT key, value, sealed FROM settings WHERE key LIKE 'one_off_actions:%'")

describe('one-off actions', () => {
  it('marks an action as done on a day, and takes the mark off again', async () => {
    expect(await getDoneActions(vault, profileId)).toEqual({})
    await setActionDone(vault, profileId, 'do-not-call-register', '2026-11-20')
    expect(await getDoneActions(vault, profileId)).toEqual({ 'do-not-call-register': { doneOn: '2026-11-20' } })

    await setActionDone(vault, profileId, 'do-not-call-register', null)
    expect(await getDoneActions(vault, profileId)).toEqual({})
    // The row goes when nothing is marked any more.
    expect(rows()).toEqual([])
  })

  it('keeps both marks when two are made at the same moment', async () => {
    await Promise.all([
      setActionDone(vault, profileId, 'do-not-call-register', '2026-11-20'),
      setActionDone(vault, profileId, 'another-register', '2026-11-21'),
      setActionDone(vault, profileId, 'a-third', '2026-11-22'),
    ])
    expect(await getDoneActions(vault, profileId)).toEqual({
      'do-not-call-register': { doneOn: '2026-11-20' },
      'another-register': { doneOn: '2026-11-21' },
      'a-third': { doneOn: '2026-11-22' },
    })
    expect(rows()).toHaveLength(1)
  })

  it('keeps a mark that is made while another is taken off', async () => {
    await setActionDone(vault, profileId, 'do-not-call-register', '2026-11-20')
    await Promise.all([
      setActionDone(vault, profileId, 'do-not-call-register', null),
      setActionDone(vault, profileId, 'another-register', '2026-11-21'),
    ])
    expect(await getDoneActions(vault, profileId)).toEqual({ 'another-register': { doneOn: '2026-11-21' } })
  })

  it('keeps each person\'s marks in a row of their own', async () => {
    // The row's key holds a profile's ID and nothing else, so a second person needs nothing more than an ID.
    const other = 'a-second-profile-id'
    await setActionDone(vault, profileId, 'do-not-call-register', '2026-11-20')
    await setActionDone(vault, other, 'do-not-call-register', '2026-11-25')
    expect(await getDoneActions(vault, profileId)).toEqual({ 'do-not-call-register': { doneOn: '2026-11-20' } })
    expect(await getDoneActions(vault, other)).toEqual({ 'do-not-call-register': { doneOn: '2026-11-25' } })
    expect(rows()).toHaveLength(2)
  })

  it('seals which action and which day; that a row exists, and when it was last written, can be read in the file', async () => {
    await setActionDone(vault, profileId, 'do-not-call-register', '2026-11-20')
    const [row] = rows()
    expect(row.key).toBe(`one_off_actions:${profileId}`)
    expect(row.value).toBeNull()
    expect(row.sealed).toMatch(/^s1\./)

    const bytes = test.fileBytes()
    expect(containsText(bytes, 'do-not-call-register')).toBe(false)
    expect(containsText(bytes, '2026-11-20')).toBe(false)
    // Readable, and said so in the README: the row's key and the time it was written.
    expect(containsText(bytes, 'one_off_actions:')).toBe(true)
  })
})
