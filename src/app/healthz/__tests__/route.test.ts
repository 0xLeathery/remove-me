/**
 * GET /healthz: what a container supervisor asks. It must say whether the
 * app can work (data directory, SQLite, registry) and nothing about the vault.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)

import { closeDb, getDbPath } from '@/lib/db'
import { forgetHealthStatus } from '@/lib/health'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { GET } from '../route'

const REGISTRY_SLOT = Symbol.for('remove-me.registry')
const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }

let data: TestDataDir
let scratch: string

async function answer(): Promise<{ status: number; cacheControl: string | null; body: string }> {
  const response = await GET()
  return {
    status: response.status,
    cacheControl: response.headers.get('cache-control'),
    body: await response.text(),
  }
}

function forgetRegistry() {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_SLOT]
}

beforeEach(() => {
  data = useTestDataDir('healthz')
  forgetHealthStatus()
  scratch = mkdtempSync(join(tmpdir(), 'remove-me-healthz-scratch-'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  forgetRegistry()
  lockVault()
  closeDb()
  data.cleanup()
  rmSync(scratch, { recursive: true, force: true })
})

describe('GET /healthz', () => {
  it('answers 200 when the data directory is writable, SQLite opens a database and the registry loads', async () => {
    expect(await answer()).toEqual({ status: 200, cacheControl: 'no-store', body: '{"status":"ok"}' })
  })

  it('does not create the vault database and leaves nothing behind', async () => {
    await answer()
    await answer()
    expect(existsSync(getDbPath())).toBe(false)
    expect(readdirSync(data.dir)).toEqual([])
  })

  it('creates a data directory that does not exist yet', async () => {
    process.env.REMOVE_ME_DATA_DIR = join(data.dir, 'not', 'yet')
    expect((await answer()).status).toBe(200)
    expect(readdirSync(join(data.dir, 'not', 'yet'))).toEqual([])
  })

  it('gives the same answer with no vault, a locked vault and an unlocked one, with or without the session', async () => {
    const none = await answer()

    // A fresh check each time: the answer must be the same because the
    // vault is not consulted, not because an earlier answer was kept.
    const { sessionToken } = await createVault('correct horse battery staple', FAST)
    jar.set(SESSION_COOKIE, sessionToken)
    forgetHealthStatus()
    const unlockedWithSession = await answer()
    jar.clear()
    forgetHealthStatus()
    const unlockedWithoutSession = await answer()

    lockVault()
    forgetHealthStatus()
    const locked = await answer()

    for (const other of [unlockedWithSession, unlockedWithoutSession, locked]) expect(other).toEqual(none)
    expect(none.status).toBe(200)
  })

  it('does not count as activity and does not unlock or lock anything', async () => {
    const { sessionToken } = await createVault('correct horse battery staple', FAST)
    jar.set(SESSION_COOKIE, sessionToken)
    const { sessionTimeLeftMs, idleLimitMs } = await import('@/lib/vault/core')
    const later = Date.now() + idleLimitMs() - 1000
    await answer()
    // Had the check counted as activity "now", this would still be the full limit.
    expect(sessionTimeLeftMs(sessionToken, later)).toBeLessThanOrEqual(1000)
  })

  it('answers 503 with no detail when the data directory cannot be written', async () => {
    const file = join(scratch, 'a-file')
    writeFileSync(file, 'x')
    process.env.REMOVE_ME_DATA_DIR = join(file, 'data')
    expect(await answer()).toEqual({ status: 503, cacheControl: 'no-store', body: '{"status":"unavailable"}' })
  })

  it('answers 503 when the registry does not load', async () => {
    forgetRegistry()
    vi.spyOn(process, 'cwd').mockReturnValue(scratch)
    expect(await answer()).toEqual({ status: 503, cacheControl: 'no-store', body: '{"status":"unavailable"}' })
  })

  it('logs which check failed, and nothing else', async () => {
    forgetRegistry()
    vi.spyOn(process, 'cwd').mockReturnValue(scratch)
    await answer()
    expect(vi.mocked(console.error).mock.calls).toEqual([['remove-me: health check failed: registry']])
  })

  it('does its work once for requests that follow one another, and logs a failure once', async () => {
    const touched = () => statSync(data.dir, { bigint: true }).mtimeNs
    const first = await answer()
    const afterFirst = touched()
    for (let i = 0; i < 5; i += 1) expect(await answer()).toEqual(first)
    expect(touched()).toBe(afterFirst)

    forgetHealthStatus()
    forgetRegistry()
    vi.spyOn(process, 'cwd').mockReturnValue(scratch)
    for (let i = 0; i < 5; i += 1) expect((await answer()).status).toBe(503)
    expect(vi.mocked(console.error).mock.calls).toEqual([['remove-me: health check failed: registry']])
  })
})
