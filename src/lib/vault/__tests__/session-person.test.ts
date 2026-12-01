/**
 * Whose profile a session works on. The choice is kept in the server's
 * memory beside the key: in no file, no cookie and no answer the browser
 * gets. What the browser may see is a mark that changes with each choice
 * and says nothing about who was chosen.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDbPath } from '@/lib/db'
import {
  chooseSessionPerson,
  createVault,
  lockVault,
  sessionPerson,
  sessionTimeLeftMs,
  settleSessionPerson,
  unlockVault,
} from '../core'

const PASSPHRASE = 'correct horse battery staple'
const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }
const SOMEONE = '5b0d9a52-7f43-4d0e-8a5e-0a4be0a4f2a1'
const SOMEONE_ELSE = 'c1a7f1de-1f0b-4f3a-9d57-52a8a5f6f0b2'

let dir: string
const savedDir = process.env.REMOVE_ME_DATA_DIR
const savedIdle = process.env.REMOVE_ME_IDLE_LOCK_SECONDS

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-person-'))
  process.env.REMOVE_ME_DATA_DIR = dir
  delete process.env.REMOVE_ME_IDLE_LOCK_SECONDS
})

afterEach(() => {
  lockVault()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
  if (savedDir === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedDir
  if (savedIdle === undefined) delete process.env.REMOVE_ME_IDLE_LOCK_SECONDS
  else process.env.REMOVE_ME_IDLE_LOCK_SECONDS = savedIdle
})

describe('the person a session works on', () => {
  it('is nobody in particular after setup: the first profile created is used', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const person = sessionPerson(sessionToken)
    expect(person?.profileId).toBeNull()
    expect(person?.mark).toMatch(/^[A-Za-z0-9_-]{16,}$/)
  })

  it('is remembered once chosen, with a new mark for each change of person', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const before = sessionPerson(sessionToken)!

    expect(chooseSessionPerson(sessionToken, SOMEONE)).toBe(true)
    const chosen = sessionPerson(sessionToken)!
    expect(chosen.profileId).toBe(SOMEONE)
    expect(chosen.mark).not.toBe(before.mark)

    expect(chooseSessionPerson(sessionToken, SOMEONE_ELSE)).toBe(true)
    const next = sessionPerson(sessionToken)!
    expect(next.profileId).toBe(SOMEONE_ELSE)
    expect(new Set([before.mark, chosen.mark, next.mark]).size).toBe(3)

  })

  it('keeps the mark when the person chosen is the one it already works on', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    chooseSessionPerson(sessionToken, SOMEONE)
    const chosen = sessionPerson(sessionToken)!

    // Nothing changed, so no page is out of date: other tabs keep what is typed in them.
    expect(chooseSessionPerson(sessionToken, SOMEONE)).toBe(true)
    expect(sessionPerson(sessionToken)).toEqual(chosen)
  })

  it('gives a new mark each time it goes back to "the first profile": who that is may have changed', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const before = sessionPerson(sessionToken)!

    // After a person is removed: the first profile is now someone else.
    expect(chooseSessionPerson(sessionToken, null)).toBe(true)
    const after = sessionPerson(sessionToken)!
    expect(after.profileId).toBeNull()
    expect(after.mark).not.toBe(before.mark)
  })

  it('settles who "the first profile" is under the mark it has, once and for that mark only', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const { mark } = sessionPerson(sessionToken)!

    // A page was rendered for the first profile: the mark now stands for that person.
    expect(settleSessionPerson(sessionToken, mark, SOMEONE)).toBe(true)
    expect(sessionPerson(sessionToken)).toEqual({ profileId: SOMEONE, mark })
    // The same answer again is fine; another person under the same mark is not.
    expect(settleSessionPerson(sessionToken, mark, SOMEONE)).toBe(true)
    expect(settleSessionPerson(sessionToken, mark, SOMEONE_ELSE)).toBe(false)
    expect(sessionPerson(sessionToken)).toEqual({ profileId: SOMEONE, mark })

    // Under another mark, or without the session, nothing is settled.
    chooseSessionPerson(sessionToken, null)
    expect(settleSessionPerson(sessionToken, mark, SOMEONE)).toBe(false)
    expect(settleSessionPerson('not-the-session-token', sessionPerson(sessionToken)!.mark, SOMEONE)).toBe(false)
    expect(sessionPerson(sessionToken)!.profileId).toBeNull()
  })

  it('says nothing about the person in the mark', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    chooseSessionPerson(sessionToken, SOMEONE)
    const first = sessionPerson(sessionToken)!.mark
    chooseSessionPerson(sessionToken, SOMEONE_ELSE)
    chooseSessionPerson(sessionToken, SOMEONE)
    // The same person twice gives two unrelated marks, and neither holds the ID.
    const second = sessionPerson(sessionToken)!.mark
    expect(second).not.toBe(first)
    expect(first).not.toContain(SOMEONE.slice(0, 8))
    expect(second).not.toContain(SOMEONE.slice(0, 8))
  })

  it('cannot be read or set without the session', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    chooseSessionPerson(sessionToken, SOMEONE)

    for (const token of [undefined, '', 'not-the-session-token']) {
      expect(sessionPerson(token)).toBeNull()
      expect(chooseSessionPerson(token, SOMEONE_ELSE)).toBe(false)
    }
    expect(sessionPerson(sessionToken)?.profileId).toBe(SOMEONE)
  })

  it('goes with the lock, and every unlock starts again from the first profile', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    chooseSessionPerson(sessionToken, SOMEONE)
    const earlier = sessionPerson(sessionToken)!.mark

    lockVault()
    expect(sessionPerson(sessionToken)).toBeNull()
    expect(chooseSessionPerson(sessionToken, SOMEONE)).toBe(false)

    const again = await unlockVault({ passphrase: PASSPHRASE })
    const person = sessionPerson(again!.sessionToken)!
    expect(person.profileId).toBeNull()
    expect(person.mark).not.toBe(earlier)
    // The earlier session's token is worth nothing now.
    expect(sessionPerson(sessionToken)).toBeNull()
  })

  it('is not activity to ask', async () => {
    process.env.REMOVE_ME_IDLE_LOCK_SECONDS = '60'
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const start = Date.now()

    // Asked 50 seconds in: the limit is not pushed back.
    const left = sessionTimeLeftMs(sessionToken, start + 50_000)!
    sessionPerson(sessionToken)
    expect(sessionTimeLeftMs(sessionToken, start + 50_000)).toBe(left)
  })

  it('is in no file', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    chooseSessionPerson(sessionToken, SOMEONE)
    const { mark } = sessionPerson(sessionToken)!
    closeDb()
    const file = readFileSync(getDbPath()).toString('latin1')
    expect(file).not.toContain(SOMEONE)
    expect(file).not.toContain(mark)
  })
})
