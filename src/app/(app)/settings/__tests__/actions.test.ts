import { existsSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

// Records whether the key was still in memory at the moment the files went.
const order = vi.hoisted(() => ({ keyHeldWhenFilesRemoved: undefined as boolean | undefined }))

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>()
  const { sessionTimeLeftMs } = await import('@/lib/vault/core')
  const { jar } = await import('@/test-support/next-mocks')
  return {
    ...actual,
    deleteDatabaseFiles: () => {
      // Before the files go, the database can still say whether a vault exists.
      order.keyHeldWhenFilesRemoved = sessionTimeLeftMs(jar.get('rm_session')) !== null
      actual.deleteDatabaseFiles()
    },
  }
})

import { closeDb, getDb, getDbPath } from '@/lib/db'
import { SESSION_COOKIE, getVaultStatus } from '@/lib/vault'
import { confirmRecoveryKey, createVault, lockVault, recoveryKeyPending, unlockVault } from '@/lib/vault/core'
import { form, jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { changePassphraseAction, deleteEverythingAction, replaceRecoveryKeyAction } from '../actions'

const PASSPHRASE = 'correct horse battery staple'
const NEW_PASSPHRASE = 'wombat lantern harbour 73'

let data: TestDataDir
let recoveryKey: string

function wraps(): unknown {
  return getDb().get('SELECT kdf_params, salt, wrapped_dek, recovery_wrapped_dek FROM vault_meta WHERE id = 1')
}

/** Whether the secret opens the vault after a restart. */
async function opens(secret: { passphrase: string } | { recoveryKey: string }): Promise<boolean> {
  lockVault()
  closeDb()
  return (await unlockVault(secret)) !== null
}

beforeEach(async () => {
  data = useTestDataDir('settings')
  order.keyHeldWhenFilesRemoved = undefined
  const created = await createVault(PASSPHRASE, {
    kdfParams: { N: 2 ** 14, r: 8, p: 1 },
  })
  recoveryKey = created.recoveryKey
  confirmRecoveryKey()
  jar.set(SESSION_COOKIE, created.sessionToken)
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

describe('deleteEverythingAction', () => {
  it('does nothing for a caller with no session', async () => {
    jar.clear()
    const result = await deleteEverythingAction({}, form({ confirmation: 'delete everything' }))
    expect(result.done).toBeUndefined()
    expect(result.error).toMatch(/locked/i)
    expect(existsSync(getDbPath())).toBe(true)
    expect(order.keyHeldWhenFilesRemoved).toBeUndefined()
  })

  it('does nothing for a caller with a wrong session', async () => {
    jar.set(SESSION_COOKIE, 'not-the-session')
    const result = await deleteEverythingAction({}, form({ confirmation: 'delete everything' }))
    expect(result.done).toBeUndefined()
    expect(existsSync(getDbPath())).toBe(true)
  })

  it('does nothing when the confirmation is wrong, and leaves the vault unlocked', async () => {
    for (const typed of ['', 'delete', 'delete everythin', 'delete everything now', 'yes']) {
      const result = await deleteEverythingAction({}, form({ confirmation: typed }))
      expect(result.done, typed).toBeUndefined()
      expect(result.error, typed).toContain('delete everything')
    }
    expect(await deleteEverythingAction({}, new FormData())).toMatchObject({ error: expect.any(String) })
    expect(existsSync(getDbPath())).toBe(true)
    expect(await getVaultStatus()).toBe('unlocked')
    expect(order.keyHeldWhenFilesRemoved).toBeUndefined()
  })

  it('clears the key before it removes the files, then the cookie', async () => {
    const result = await deleteEverythingAction({}, form({ confirmation: ' Delete Everything ' }))
    expect(result).toEqual({ done: true })
    expect(order.keyHeldWhenFilesRemoved).toBe(false)
    expect(existsSync(getDbPath())).toBe(false)
    expect(jar.has(SESSION_COOKIE)).toBe(false)
    expect(await getVaultStatus()).toBe('uninitialised')
  })
})

describe('changePassphraseAction', () => {
  const change = (fields: Record<string, string>) => changePassphraseAction({}, form(fields))
  const good = { current: PASSPHRASE, passphrase: NEW_PASSPHRASE, confirmation: NEW_PASSPHRASE }

  it('refuses a wrong current passphrase and changes nothing', async () => {
    const before = wraps()
    const result = await change({ ...good, current: 'not the passphrase at all' })
    expect(result.done).toBeUndefined()
    expect(result.error).toMatch(/current passphrase/i)
    expect(wraps()).toEqual(before)
    expect(await getVaultStatus()).toBe('unlocked')
  })

  it('applies the rules of setup to the new passphrase', async () => {
    const before = wraps()
    expect((await change({ ...good, passphrase: 'elevenchars', confirmation: 'elevenchars' })).error).toBe(
      'Use at least 12 characters.'
    )
    expect((await change({ ...good, passphrase: ' '.repeat(14), confirmation: ' '.repeat(14) })).error).toBe(
      'A passphrase cannot be only spaces.'
    )
    expect((await change({ ...good, confirmation: `${NEW_PASSPHRASE}!` })).error).toBe(
      'The two passphrases do not match.'
    )
    expect((await change({ current: PASSPHRASE })).error).toBeDefined()
    expect((await change({ ...good, passphrase: PASSPHRASE, confirmation: PASSPHRASE })).error).toMatch(
      /same as the current/i
    )
    expect(wraps()).toEqual(before)
  })

  it('changes it: the session stays unlocked, the old one fails, the new one and the recovery key unlock', async () => {
    expect(await change(good)).toEqual({ done: true })
    expect(await getVaultStatus()).toBe('unlocked')

    expect(await opens({ passphrase: PASSPHRASE })).toBe(false)
    expect(await opens({ passphrase: NEW_PASSPHRASE })).toBe(true)
    expect(await opens({ recoveryKey })).toBe(true)
  })

  it('never puts a passphrase in its answer', async () => {
    for (const fields of [good, { ...good, current: 'wrong wrong wrong' }]) {
      const answer = JSON.stringify(await change(fields))
      expect(answer).not.toContain(PASSPHRASE)
      expect(answer).not.toContain(NEW_PASSPHRASE)
    }
  })
})

describe('replaceRecoveryKeyAction', () => {
  const replace = (fields: Record<string, string>) => replaceRecoveryKeyAction({}, form(fields))

  it('refuses a wrong passphrase and changes nothing', async () => {
    const before = wraps()
    const result = await replace({ passphrase: 'not the passphrase at all' })
    expect(result.recoveryKey).toBeUndefined()
    expect(result.error).toMatch(/passphrase is not right/i)
    expect((await replace({})).error).toBeDefined()
    expect(wraps()).toEqual(before)
    expect(recoveryKeyPending()).toBe(false)
  })

  it('gives the new key once, marks it unconfirmed, and the old key stops working', async () => {
    const result = await replace({ passphrase: PASSPHRASE })
    expect(result.error).toBeUndefined()
    expect(result.recoveryKey).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/)
    expect(result.recoveryKey).not.toBe(recoveryKey)
    expect(recoveryKeyPending()).toBe(true)
    expect(await getVaultStatus()).toBe('unlocked')

    expect(await opens({ recoveryKey })).toBe(false)
    expect(await opens({ recoveryKey: result.recoveryKey! })).toBe(true)
    expect(await opens({ passphrase: PASSPHRASE })).toBe(true)
  })
})
