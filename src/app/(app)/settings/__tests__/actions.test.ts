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

import { closeDb, getDbPath } from '@/lib/db'
import { SESSION_COOKIE, getVaultStatus } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { form, jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { deleteEverythingAction } from '../actions'

let data: TestDataDir

beforeEach(async () => {
  data = useTestDataDir('settings')
  order.keyHeldWhenFilesRemoved = undefined
  const { sessionToken } = await createVault('correct horse battery staple', {
    kdfParams: { N: 2 ** 14, r: 8, p: 1 },
  })
  jar.set(SESSION_COOKIE, sessionToken)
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
