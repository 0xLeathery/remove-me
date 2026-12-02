/**
 * GET /vault/status: what a page left open asks, to know when to leave for
 * the unlock screen. It must not keep the vault open and must tell a caller
 * without the session nothing.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/lib/db'

// A stand-in for the browser's cookie jar as Next.js exposes it.
const jar = new Map<string, string>()

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value)
    },
    delete: (name: string) => {
      jar.delete(name)
    },
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`)
  },
}))

import { GET } from '@/app/vault/status/route'
import { chooseProfile, getVaultStatus, lock, setUpVault } from '../index'
import { idleLimitMs, lockVault } from '../core'

const PASSPHRASE = 'correct horse battery staple'

let dir: string
const savedDir = process.env.REMOVE_ME_DATA_DIR
const savedIdle = process.env.REMOVE_ME_IDLE_LOCK_SECONDS

/** The parts of an answer a caller can see. */
async function answer(): Promise<{ status: number; cacheControl: string | null; body: string }> {
  const response = await GET()
  return {
    status: response.status,
    cacheControl: response.headers.get('cache-control'),
    body: await response.text(),
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-status-'))
  process.env.REMOVE_ME_DATA_DIR = dir
  delete process.env.REMOVE_ME_IDLE_LOCK_SECONDS
  jar.clear()
  vi.useRealTimers()
})

afterEach(() => {
  vi.useRealTimers()
  lockVault()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
  if (savedDir === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedDir
  if (savedIdle === undefined) delete process.env.REMOVE_ME_IDLE_LOCK_SECONDS
  else process.env.REMOVE_ME_IDLE_LOCK_SECONDS = savedIdle
})

describe('GET /vault/status', () => {
  it('tells the browser that holds the session how long is left', async () => {
    await setUpVault(PASSPHRASE)
    const { status, cacheControl, body } = await answer()
    expect(status).toBe(200)
    expect(cacheControl).toBe('no-store')

    const parsed = JSON.parse(body)
    expect(Object.keys(parsed).sort()).toEqual(['idleRemainingMs', 'person', 'state'])
    expect(parsed.state).toBe('unlocked')
    expect(parsed.idleRemainingMs).toBeGreaterThan(idleLimitMs() - 5000)
    expect(parsed.idleRemainingMs).toBeLessThanOrEqual(idleLimitMs())
  })

  it('carries the mark of the choice of person, which changes with a switch and is not the profile', async () => {
    await setUpVault(PASSPHRASE)
    const before = JSON.parse((await answer()).body).person
    expect(before).toMatch(/^[A-Za-z0-9_-]{16,}$/)
    // Asking again changes nothing.
    expect(JSON.parse((await answer()).body).person).toBe(before)

    const profileId = '5b0d9a52-7f43-4d0e-8a5e-0a4be0a4f2a1'
    const chosen = await chooseProfile(profileId)
    const after = (await answer()).body
    // The switch answers with the new mark, which is the one every page is now told.
    expect(JSON.parse(after).person).toBe(chosen)
    expect(chosen).not.toBe(before)
    expect(after).not.toContain(profileId)
  })

  it('gives a caller without the session the same answer in every state', async () => {
    const beforeSetup = await answer()
    expect(beforeSetup).toEqual({ status: 200, cacheControl: 'no-store', body: '{"state":"locked"}' })

    await setUpVault(PASSPHRASE)
    const token = jar.get('rm_session')

    jar.clear()
    expect(await answer(), 'unlocked for another browser').toEqual(beforeSetup)

    jar.set('rm_session', 'A'.repeat(43))
    expect(await answer(), 'a made-up cookie').toEqual(beforeSetup)

    if (token) jar.set('rm_session', token)
    await lock()
    expect(await answer(), 'locked').toEqual(beforeSetup)
    if (token) jar.set('rm_session', token)
    expect(await answer(), 'locked, with the old cookie').toEqual(beforeSetup)
  })

  it('does not keep the vault open: asking is not activity', async () => {
    process.env.REMOVE_ME_IDLE_LOCK_SECONDS = '60'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
    await setUpVault(PASSPHRASE)

    // Asked every ten seconds, the time left keeps falling.
    const seen: number[] = []
    for (let step = 0; step < 5; step++) {
      vi.advanceTimersByTime(10_000)
      seen.push(JSON.parse((await answer()).body).idleRemainingMs)
    }
    expect(seen).toEqual([50_000, 40_000, 30_000, 20_000, 10_000])

    vi.advanceTimersByTime(10_000)
    expect((await answer()).body).toBe('{"state":"locked"}')
    expect(await getVaultStatus()).toBe('locked')
  })
})
