import { existsSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

// The real key derivation takes a few hundred milliseconds; these tests are not about it.
vi.mock('@/lib/vault/kdf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/vault/kdf')>()
  return { ...actual, DEFAULT_SCRYPT_PARAMS: { N: 2 ** 14, r: 8, p: 1 } }
})

import { closeDb, getDb, getDbPath } from '@/lib/db'
import { SESSION_COOKIE, getVaultStatus, recoveryKeyPending } from '@/lib/vault'
import { lockVault, unlockVault } from '@/lib/vault/core'
import { form, jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { confirmRecoveryKeyAction, restartSetupAction, setupAction } from '../actions'

const PASSPHRASE = 'correct horse battery staple'

let data: TestDataDir

beforeEach(() => {
  data = useTestDataDir('setup')
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

async function setUp() {
  const result = await setupAction({}, form({ passphrase: PASSPHRASE, confirmation: PASSPHRASE }))
  expect(result.recoveryKey).toBeTruthy()
  return result.recoveryKey as string
}

function addProfileRow() {
  getDb().run(
    `INSERT INTO profiles (id, jurisdiction, sealed, onboarding_completed, created_at, updated_at)
     VALUES ('p1', 'AU-QLD', 'sealed', 1, 'now', 'now')`
  )
}

describe('setupAction', () => {
  it('refuses a passphrase that is only whitespace, or too short, and creates nothing', async () => {
    const blank = ' '.repeat(12)
    expect(await setupAction({}, form({ passphrase: blank, confirmation: blank }))).toEqual({
      error: 'A passphrase cannot be only spaces.',
    })
    expect(await setupAction({}, form({ passphrase: 'short', confirmation: 'short' }))).toEqual({
      error: 'Use at least 12 characters.',
    })
    expect(await setupAction({}, form({ passphrase: PASSPHRASE, confirmation: 'something else' }))).toEqual({
      error: 'The two passphrases do not match.',
    })
    expect(existsSync(getDbPath())).toBe(false)
  })

  it('creates the vault with its recovery key marked as not yet saved', async () => {
    await setUp()
    expect(await getVaultStatus()).toBe('unlocked')
    expect(recoveryKeyPending()).toBe(true)
  })

  it('refuses when a vault already exists', async () => {
    await setUp()
    const again = await setupAction({}, form({ passphrase: PASSPHRASE, confirmation: PASSPHRASE }))
    expect(again.recoveryKey).toBeUndefined()
    expect(again.error).toMatch(/already been set up/)
  })
})

describe('recoveryKeyPending', () => {
  it('is false before setup, and does not create the database', () => {
    expect(recoveryKeyPending()).toBe(false)
    expect(existsSync(getDbPath())).toBe(false)
  })

  it('is false for a vault made before this was recorded', async () => {
    await setUp()
    getDb().run("DELETE FROM settings WHERE key = 'recovery_key_pending'")
    expect(recoveryKeyPending()).toBe(false)
  })

  it('survives a lock and a restart', async () => {
    await setUp()
    lockVault()
    closeDb()
    expect(recoveryKeyPending()).toBe(true)
  })
})

describe('confirmRecoveryKeyAction', () => {
  it('records that the key was saved', async () => {
    await setUp()
    expect(await confirmRecoveryKeyAction()).toEqual({ ok: true })
    expect(recoveryKeyPending()).toBe(false)
  })

  it('does nothing for a caller with no session', async () => {
    await setUp()
    jar.clear()
    expect(await confirmRecoveryKeyAction()).toMatchObject({ ok: false, error: expect.stringMatching(/locked/i) })
    expect(recoveryKeyPending()).toBe(true)
  })
})

describe('restartSetupAction', () => {
  it('deletes a vault whose key was never saved and that holds no profile, clearing the key first', async () => {
    await setUp()
    expect(await restartSetupAction()).toEqual({ done: true })
    expect(existsSync(getDbPath())).toBe(false)
    expect(jar.has(SESSION_COOKIE)).toBe(false)
    expect(await getVaultStatus()).toBe('uninitialised')
    // Nothing is left in memory: the old passphrase opens nothing.
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
  })

  it('does nothing for a caller with no session', async () => {
    await setUp()
    jar.clear()
    expect(await restartSetupAction()).toMatchObject({ error: expect.stringMatching(/locked/i) })
    expect(existsSync(getDbPath())).toBe(true)
  })

  it('refuses once the vault holds a profile', async () => {
    await setUp()
    addProfileRow()
    const result = await restartSetupAction()
    expect(result.done).toBeUndefined()
    expect(result.error).toMatch(/profile/)
    expect(existsSync(getDbPath())).toBe(true)
    expect(await getVaultStatus()).toBe('unlocked')
  })

  it('refuses once the recovery key has been confirmed as saved', async () => {
    await setUp()
    await confirmRecoveryKeyAction()
    const result = await restartSetupAction()
    expect(result.done).toBeUndefined()
    expect(existsSync(getDbPath())).toBe(true)
  })
})
