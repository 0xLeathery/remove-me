import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/lib/db'
import { getDoneActions, setActionDone } from '../one-off-actions'
import { createProfile, removeProfile } from "../profiles"
import { MINIMAL_PROFILE, SECOND_PROFILE, actingAs, containsText, createTestVault, vault, type TestVault } from './helpers'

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
    expect(await getDoneActions(vault)).toEqual({})
    await setActionDone(vault, 'do-not-call-register', '2026-11-20')
    expect(await getDoneActions(vault)).toEqual({ 'do-not-call-register': { doneOn: '2026-11-20' } })

    await setActionDone(vault, 'do-not-call-register', null)
    expect(await getDoneActions(vault)).toEqual({})
    // The row goes when nothing is marked any more.
    expect(rows()).toEqual([])
  })

  it('keeps both marks when two are made at the same moment', async () => {
    await Promise.all([
      setActionDone(vault, 'do-not-call-register', '2026-11-20'),
      setActionDone(vault, 'another-register', '2026-11-21'),
      setActionDone(vault, 'a-third', '2026-11-22'),
    ])
    expect(await getDoneActions(vault)).toEqual({
      'do-not-call-register': { doneOn: '2026-11-20' },
      'another-register': { doneOn: '2026-11-21' },
      'a-third': { doneOn: '2026-11-22' },
    })
    expect(rows()).toHaveLength(1)
  })

  it('keeps a mark that is made while another is taken off', async () => {
    await setActionDone(vault, 'do-not-call-register', '2026-11-20')
    await Promise.all([
      setActionDone(vault, 'do-not-call-register', null),
      setActionDone(vault, 'another-register', '2026-11-21'),
    ])
    expect(await getDoneActions(vault)).toEqual({ 'another-register': { doneOn: '2026-11-21' } })
  })

  it('keeps each person\'s marks in a row of their own, which the other cannot read or change', async () => {
    const second = actingAs(await createProfile(vault, SECOND_PROFILE, { after: 1 }))
    await setActionDone(vault, 'do-not-call-register', '2026-11-20')
    await setActionDone(second, 'do-not-call-register', '2026-11-25')
    expect(await getDoneActions(vault)).toEqual({ 'do-not-call-register': { doneOn: '2026-11-20' } })
    expect(await getDoneActions(second)).toEqual({ 'do-not-call-register': { doneOn: '2026-11-25' } })
    expect(rows().map((row) => row.key).sort()).toEqual(
      [`one_off_actions:${profileId}`, `one_off_actions:${second.profileId}`].sort()
    )

    // Taking her mark off leaves his.
    await setActionDone(second, 'do-not-call-register', null)
    expect(await getDoneActions(second)).toEqual({})
    expect(await getDoneActions(vault)).toEqual({ 'do-not-call-register': { doneOn: '2026-11-20' } })
    expect(rows()).toHaveLength(1)
  })

  it('writes nothing for a person who is no longer in the vault', async () => {
    const second = actingAs(await createProfile(vault, SECOND_PROFILE, { after: 1 }))
    await setActionDone(vault, 'do-not-call-register', '2026-11-20')
    const before = rows()

    // She is removed while a mark of hers is on its way: it finds nobody to be recorded for.
    expect(removeProfile(second)).toBe('removed')
    expect(await setActionDone(second, 'do-not-call-register', '2026-11-25')).toBe(false)
    expect(await setActionDone(second, 'do-not-call-register', null)).toBe(false)

    // No row for her, and the first person's is as it was.
    expect(rows()).toEqual(before)
    expect(await setActionDone(vault, 'another-register', '2026-11-21')).toBe(true)
  })

  it('writes nothing when the person is removed while their mark is being sealed', async () => {
    const second = actingAs(await createProfile(vault, SECOND_PROFILE, { after: 1 }))
    const before = rows()

    // The removal lands after the write has read the row and before its transaction.
    const slow = {
      ...second,
      seal: async (...args: Parameters<typeof second.seal>) => {
        const sealed = await second.seal(...args)
        expect(removeProfile(second)).toBe('removed')
        return sealed
      },
    }
    expect(await setActionDone(slow, 'do-not-call-register', '2026-11-25')).toBe(false)
    expect(rows()).toEqual(before)
  })

  it('seals which action and which day; that a row exists, and when it was last written, can be read in the file', async () => {
    await setActionDone(vault, 'do-not-call-register', '2026-11-20')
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
