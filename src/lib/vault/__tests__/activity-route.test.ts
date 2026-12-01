/**
 * POST /vault/activity: what the letter editor sends while the person is
 * typing, so that a long edit is not cut off by the idle lock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)

import * as route from '@/app/vault/activity/route'
import { closeDb } from '@/lib/db'
import { jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { SESSION_COOKIE } from '../index'
import { createVault, idleLimitMs, lockVault, sessionTimeLeftMs } from '../core'

const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }

let data: TestDataDir
const savedIdle = process.env.REMOVE_ME_IDLE_LOCK_SECONDS

async function answer(): Promise<{ status: number; cacheControl: string | null; body: Record<string, unknown> }> {
  const response = await route.POST()
  return {
    status: response.status,
    cacheControl: response.headers.get('cache-control'),
    body: (await response.json()) as Record<string, unknown>,
  }
}

beforeEach(() => {
  data = useTestDataDir('activity')
  process.env.REMOVE_ME_IDLE_LOCK_SECONDS = '60'
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})

afterEach(() => {
  vi.useRealTimers()
  lockVault()
  closeDb()
  data.cleanup()
  if (savedIdle === undefined) delete process.env.REMOVE_ME_IDLE_LOCK_SECONDS
  else process.env.REMOVE_ME_IDLE_LOCK_SECONDS = savedIdle
})

describe('POST /vault/activity', () => {
  it('restarts the idle limit for the browser that holds the session, and says how long it now has', async () => {
    const { sessionToken } = await createVault('correct horse battery staple', FAST)
    jar.set(SESSION_COOKIE, sessionToken)

    vi.advanceTimersByTime(50_000)
    expect(sessionTimeLeftMs(sessionToken)).toBe(10_000)

    expect(await answer()).toEqual({
      status: 200,
      cacheControl: 'no-store',
      body: { state: 'unlocked', idleRemainingMs: idleLimitMs() },
    })
    expect(sessionTimeLeftMs(sessionToken)).toBe(60_000)

    // Typing on, with a ping now and then, keeps the vault open past the limit.
    vi.advanceTimersByTime(50_000)
    expect((await answer()).body.state).toBe('unlocked')
    vi.advanceTimersByTime(50_000)
    expect(sessionTimeLeftMs(sessionToken)).toBe(10_000)
  })

  it('does nothing for a caller without the session, and tells it nothing', async () => {
    const { sessionToken } = await createVault('correct horse battery staple', FAST)
    vi.advanceTimersByTime(50_000)

    for (const cookie of [undefined, 'a-guess']) {
      jar.clear()
      if (cookie) jar.set(SESSION_COOKIE, cookie)
      expect(await answer()).toEqual({ status: 200, cacheControl: 'no-store', body: { state: 'locked' } })
    }
    // The real session was not extended by the strangers.
    expect(sessionTimeLeftMs(sessionToken)).toBe(10_000)
  })

  it('gives the same answer when the vault is locked or does not exist', async () => {
    expect((await answer()).body).toEqual({ state: 'locked' })
    const { sessionToken } = await createVault('correct horse battery staple', FAST)
    jar.set(SESSION_COOKIE, sessionToken)
    lockVault()
    expect((await answer()).body).toEqual({ state: 'locked' })
  })

  it('cannot revive a session that has already passed the limit', async () => {
    const { sessionToken } = await createVault('correct horse battery staple', FAST)
    jar.set(SESSION_COOKIE, sessionToken)
    vi.advanceTimersByTime(61_000)
    expect((await answer()).body).toEqual({ state: 'locked' })
  })

  it('answers POST only, so that following a link or loading an image can never count as activity', () => {
    expect(Object.keys(route).filter((name) => /^[A-Z]+$/.test(name))).toEqual(['POST'])
  })
})
