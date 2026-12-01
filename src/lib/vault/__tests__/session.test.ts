import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/lib/db'

interface StoredCookie {
  value: string
  options: Record<string, unknown>
}

// A stand-in for the browser's cookie jar as Next.js exposes it.
const jar = new Map<string, StoredCookie>()

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)?.value } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      jar.set(name, { value, options })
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

import {
  SESSION_COOKIE,
  getVaultStatus,
  lock,
  requireUnlocked,
  requireUnlockedForAction,
  setUpVault,
  unlock,
} from '../index'
import { lockVault } from '../core'

const PASSPHRASE = 'correct horse battery staple'

let dir: string
const savedDir = process.env.REMOVE_ME_DATA_DIR

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-session-'))
  process.env.REMOVE_ME_DATA_DIR = dir
  jar.clear()
})

afterEach(() => {
  lockVault()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
  if (savedDir === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedDir
})

describe('before setup', () => {
  it('reports uninitialised and sends pages to /setup', async () => {
    expect(await getVaultStatus()).toBe('uninitialised')
    await expect(requireUnlocked()).rejects.toThrow('REDIRECT:/setup')
  })

  it('gives server actions an error instead of a redirect', async () => {
    const guard = await requireUnlockedForAction()
    expect(guard).toMatchObject({ ok: false, reason: 'uninitialised' })
  })
})

describe('setUpVault', () => {
  it('sets the session cookie with the agreed attributes', async () => {
    const { recoveryKey } = await setUpVault(PASSPHRASE)
    expect(recoveryKey).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){7}$/)

    expect(SESSION_COOKIE).toBe('rm_session')
    const cookie = jar.get('rm_session')
    expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(cookie?.options).toEqual({
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      secure: false,
    })
  })

  it('leaves the vault unlocked for this browser and gives pages a sealing handle', async () => {
    await setUpVault(PASSPHRASE)
    expect(await getVaultStatus()).toBe('unlocked')

    const vault = await requireUnlocked()
    const sealed = await vault.seal('profiles', 'p1', { firstName: 'Zebediah' })
    expect(sealed).not.toContain('Zebediah')
    expect(await vault.open('profiles', 'p1', sealed)).toEqual({ firstName: 'Zebediah' })

    const guard = await requireUnlockedForAction()
    expect(guard.ok).toBe(true)
  })
})

describe('a browser without the session cookie', () => {
  it('sees a locked vault while the key is in memory', async () => {
    await setUpVault(PASSPHRASE)
    jar.clear()

    expect(await getVaultStatus()).toBe('locked')
    await expect(requireUnlocked()).rejects.toThrow('REDIRECT:/unlock')
    expect(await requireUnlockedForAction()).toMatchObject({ ok: false, reason: 'locked' })
  })

  it('is not let in by a made-up cookie', async () => {
    await setUpVault(PASSPHRASE)
    jar.set('rm_session', { value: 'A'.repeat(43), options: {} })
    await expect(requireUnlocked()).rejects.toThrow('REDIRECT:/unlock')
  })
})

describe('unlock and lock', () => {
  it('rejects a wrong passphrase without touching the cookie', async () => {
    await setUpVault(PASSPHRASE)
    await lock()
    expect(await unlock({ passphrase: 'a wrong passphrase' })).toBe(false)
    expect(jar.has('rm_session')).toBe(false)
    expect(await getVaultStatus()).toBe('locked')
  })

  it('unlocks with the passphrase or the recovery key and replaces the session', async () => {
    const { recoveryKey } = await setUpVault(PASSPHRASE)
    const first = jar.get('rm_session')?.value

    expect(await unlock({ passphrase: PASSPHRASE })).toBe(true)
    const second = jar.get('rm_session')?.value
    expect(second).not.toBe(first)
    expect(await getVaultStatus()).toBe('unlocked')

    jar.set('rm_session', { value: first ?? '', options: {} })
    expect(await getVaultStatus()).toBe('locked')

    expect(await unlock({ recoveryKey })).toBe(true)
    expect(await getVaultStatus()).toBe('unlocked')
  })

  it('lock clears the key and the cookie', async () => {
    await setUpVault(PASSPHRASE)
    const token = jar.get('rm_session')
    await lock()
    expect(jar.has('rm_session')).toBe(false)

    // Even if the browser kept the cookie, the key is gone.
    if (token) jar.set('rm_session', token)
    expect(await getVaultStatus()).toBe('locked')
    await expect(requireUnlocked()).rejects.toThrow('REDIRECT:/unlock')
  })

  it('lock from a browser without the session leaves the real session alone', async () => {
    await setUpVault(PASSPHRASE)
    const token = jar.get('rm_session')
    jar.clear()
    await lock()
    if (token) jar.set('rm_session', token)
    expect(await getVaultStatus()).toBe('unlocked')
  })

  it('a handle stops working once the vault is locked', async () => {
    await setUpVault(PASSPHRASE)
    const vault = await requireUnlocked()
    await lock()
    await expect(vault.seal('profiles', 'p1', {})).rejects.toThrow('The vault is locked')
  })
})
