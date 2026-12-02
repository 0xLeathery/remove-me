/**
 * GET /settings/backup: the download of a copy of the database file.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)

import { closeDb } from '@/lib/db'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { GET } from '../backup/route'

let data: TestDataDir

beforeEach(async () => {
  data = useTestDataDir('backup-route')
  const { sessionToken } = await createVault('correct horse battery staple', { kdfParams: { N: 2 ** 14, r: 8, p: 1 } })
  jar.set(SESSION_COOKIE, sessionToken)
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

describe('GET /settings/backup', () => {
  it('answers with the copy and its length, and forbids anything on the way from changing it', async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    const bytes = Buffer.from(await response.arrayBuffer())

    expect(bytes.subarray(0, 15).toString('latin1')).toBe('SQLite format 3')
    // The handler names the length. Next.js 16.4 takes that header off on
    // the way out and sends the body in chunks (see the route's comment and
    // `e2e/vault-upkeep.spec.ts`), so this holds here and not in a browser.
    expect(response.headers.get('content-length')).toBe(String(bytes.byteLength))
    // `no-transform`: the server's own compression stays off the file.
    const cacheControl = response.headers.get('cache-control') ?? ''
    expect(cacheControl).toContain('no-store')
    expect(cacheControl).toContain('no-transform')
    expect(response.headers.get('content-encoding')).toBeNull()
    expect(response.headers.get('content-type')).toBe('application/vnd.sqlite3')
    expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="remove-me-backup-\d{4}-\d{2}-\d{2}\.db"$/)
  })

  it('gives nothing to a browser without the session, or once the vault has locked', async () => {
    jar.clear()
    expect((await GET()).status).toBe(401)
    lockVault()
    expect((await GET()).status).toBe(401)
  })
})
