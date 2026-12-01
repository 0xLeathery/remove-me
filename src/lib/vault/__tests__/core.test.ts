import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb, getDbPath } from '@/lib/db'
import {
  IDLE_LOCK_DEFAULT_SECONDS,
  PASSPHRASE_MIN_LENGTH,
  VaultExistsError,
  VaultLockedError,
  WeakPassphraseError,
  createVault,
  idleLimitMs,
  lockVault,
  openSealed,
  passphraseProblem,
  seal,
  sessionTimeLeftMs,
  unlockVault,
  vaultExists,
  vaultStatus,
} from '../core'

const PASSPHRASE = 'correct horse battery staple'
// Small scrypt cost so the suite stays fast. One test below uses the real default.
const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }
const PERSONA = { firstName: 'Zebediah', lastName: 'Quartermaine' }

let dir: string
const savedDir = process.env.REMOVE_ME_DATA_DIR
const savedIdle = process.env.REMOVE_ME_IDLE_LOCK_SECONDS

/** What a server restart does: memory is gone, the file stays. */
function simulateRestart() {
  lockVault()
  closeDb()
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-vault-'))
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

describe('before setup', () => {
  it('reports no vault without creating the database file', () => {
    expect(vaultExists()).toBe(false)
    expect(vaultStatus(undefined)).toBe('uninitialised')
    expect(existsSync(getDbPath())).toBe(false)
  })

  it('cannot be unlocked', async () => {
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
  })
})

describe('createVault', () => {
  it('rejects a passphrase shorter than the minimum and creates nothing', async () => {
    expect(PASSPHRASE_MIN_LENGTH).toBe(12)
    await expect(createVault('elevenchars', FAST)).rejects.toBeInstanceOf(WeakPassphraseError)
    expect(vaultExists()).toBe(false)
  })

  it('rejects a passphrase that is only whitespace, however long', async () => {
    for (const blank of [' '.repeat(12), '\t'.repeat(20), '\u00a0\u3000 '.repeat(8), ' \n '.repeat(6)]) {
      const attempt = createVault(blank, FAST)
      await expect(attempt).rejects.toBeInstanceOf(WeakPassphraseError)
      await expect(attempt).rejects.toMatchObject({ problem: 'blank' })
    }
    expect(vaultExists()).toBe(false)
    expect(passphraseProblem(' '.repeat(12))).toBe('blank')
    expect(passphraseProblem('elevenchars')).toBe('too_short')
    expect(passphraseProblem('x'.repeat(1025))).toBe('too_long')
    expect(passphraseProblem(PASSPHRASE)).toBeNull()
  })

  it('records how the passphrase is normalised next to the scrypt settings', async () => {
    await createVault(PASSPHRASE, FAST)
    const meta = getDb().get<{ kdf_params: string }>('SELECT kdf_params FROM vault_meta')
    expect(JSON.parse(meta?.kdf_params ?? '{}')).toEqual({ N: 16384, r: 8, p: 1, normalisation: 'NFKC' })
  })

  it('stores scrypt with N=2^17, r=8, p=1 by default and unlocks with it', async () => {
    const { sessionToken } = await createVault(PASSPHRASE)
    const meta = getDb().get<{ kdf: string; kdf_params: string; key_version: number }>(
      'SELECT kdf, kdf_params, key_version FROM vault_meta'
    )
    expect(meta?.kdf).toBe('scrypt')
    expect(JSON.parse(meta?.kdf_params ?? '{}')).toMatchObject({ N: 131072, r: 8, p: 1 })
    expect(meta?.key_version).toBe(1)
    expect(vaultStatus(sessionToken)).toBe('unlocked')

    simulateRestart()
    expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()
  })

  it('leaves the vault unlocked for the returned session and returns a recovery key', async () => {
    const { sessionToken, recoveryKey } = await createVault(PASSPHRASE, FAST)
    expect(vaultExists()).toBe(true)
    expect(vaultStatus(sessionToken)).toBe('unlocked')
    expect(recoveryKey).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){7}$/)
  })

  it('stores nothing that reveals the passphrase, the recovery key or the session', async () => {
    const { sessionToken, recoveryKey } = await createVault(PASSPHRASE, FAST)
    closeDb()
    const file = readFileSync(getDbPath())
    for (const secret of [PASSPHRASE, recoveryKey, recoveryKey.replaceAll('-', ''), sessionToken]) {
      expect(file.includes(Buffer.from(secret, 'utf8'))).toBe(false)
      expect(file.includes(Buffer.from(secret, 'utf16le'))).toBe(false)
    }
  })

  it('refuses to replace an existing vault', async () => {
    await createVault(PASSPHRASE, FAST)
    await expect(createVault('another long passphrase', FAST)).rejects.toBeInstanceOf(
      VaultExistsError
    )
    simulateRestart()
    expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()
    expect(await unlockVault({ passphrase: 'another long passphrase' })).toBeNull()
  })

  it('lets only one of two simultaneous setups win', async () => {
    const results = await Promise.allSettled([
      createVault(PASSPHRASE, FAST),
      createVault('another long passphrase', FAST),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(getDb().all('SELECT id FROM vault_meta')).toHaveLength(1)
  })
})

describe('unlockVault', () => {
  it('unlocks with the passphrase', async () => {
    await createVault(PASSPHRASE, FAST)
    simulateRestart()
    expect(vaultStatus(undefined)).toBe('locked')

    const result = await unlockVault({ passphrase: PASSPHRASE })
    expect(result).not.toBeNull()
    expect(vaultStatus(result?.sessionToken)).toBe('unlocked')
  })

  it('rejects a wrong passphrase and stays locked', async () => {
    await createVault(PASSPHRASE, FAST)
    simulateRestart()
    expect(await unlockVault({ passphrase: 'correct horse battery stapl' })).toBeNull()
    expect(await unlockVault({ passphrase: '' })).toBeNull()
    expect(vaultStatus(undefined)).toBe('locked')
  })

  it('unlocks with the recovery key, however it is typed', async () => {
    const { recoveryKey } = await createVault(PASSPHRASE, FAST)
    simulateRestart()
    const exact = await unlockVault({ recoveryKey })
    expect(vaultStatus(exact?.sessionToken)).toBe('unlocked')

    simulateRestart()
    const sloppy = await unlockVault({ recoveryKey: recoveryKey.toLowerCase().replaceAll('-', ' ') })
    expect(vaultStatus(sloppy?.sessionToken)).toBe('unlocked')
  })

  it('rejects a wrong or malformed recovery key', async () => {
    const { recoveryKey } = await createVault(PASSPHRASE, FAST)
    simulateRestart()
    const flipped = (recoveryKey[0] === 'A' ? 'B' : 'A') + recoveryKey.slice(1)
    expect(await unlockVault({ recoveryKey: flipped })).toBeNull()
    expect(await unlockVault({ recoveryKey: 'not a recovery key' })).toBeNull()
    // The passphrase is not accepted in the recovery-key field, or the reverse.
    expect(await unlockVault({ recoveryKey: PASSPHRASE })).toBeNull()
    expect(await unlockVault({ passphrase: recoveryKey })).toBeNull()
    expect(vaultStatus(undefined)).toBe('locked')
  })

  it('does not disturb the current session when an attempt fails', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    expect(await unlockVault({ passphrase: 'a wrong passphrase' })).toBeNull()
    expect(vaultStatus(sessionToken)).toBe('unlocked')
  })

  it('fails when the wrapped key has been tampered with or swapped', async () => {
    await createVault(PASSPHRASE, FAST)
    const db = getDb()
    const meta = db.get<{ wrapped_dek: string; recovery_wrapped_dek: string }>(
      'SELECT wrapped_dek, recovery_wrapped_dek FROM vault_meta'
    )
    simulateRestart()
    getDb().run('UPDATE vault_meta SET wrapped_dek = ?', meta?.recovery_wrapped_dek ?? '')
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
  })

  it('measures the length the same way as setup: after normalisation', async () => {
    // 600 letters typed as letter + combining accent: 1,200 code points as
    // typed, 600 once normalised. Setup accepts it, so unlock must too.
    const long = 'e\u0301'.repeat(600)
    expect(Array.from(long).length).toBeGreaterThan(1024)
    await createVault(long, FAST)
    simulateRestart()
    expect(await unlockVault({ passphrase: long })).not.toBeNull()
    // The same passphrase typed with precomposed letters.
    simulateRestart()
    expect(await unlockVault({ passphrase: '\u00e9'.repeat(600) })).not.toBeNull()
  })

  it('does not run the key derivation for a passphrase longer than setup would accept', async () => {
    await createVault(PASSPHRASE, FAST)
    simulateRestart()
    expect(await unlockVault({ passphrase: 'x'.repeat(1025) })).toBeNull()
  })

  it('unlocks a vault made before the normalisation was recorded, treating it as NFKC', async () => {
    // U+FB01 is the "fi" ligature: NFKC turns it into the two letters.
    const typed = 'ﬁne words for a vault'
    await createVault(typed, FAST)
    simulateRestart()
    getDb().run('UPDATE vault_meta SET kdf_params = ?', JSON.stringify({ N: 2 ** 14, r: 8, p: 1 }))
    expect(await unlockVault({ passphrase: 'fine words for a vault' })).not.toBeNull()
  })

  it('refuses a vault that names a normalisation this version does not know', async () => {
    await createVault(PASSPHRASE, FAST)
    simulateRestart()
    getDb().run(
      'UPDATE vault_meta SET kdf_params = ?',
      JSON.stringify({ N: 2 ** 14, r: 8, p: 1, normalisation: 'NFC' })
    )
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
  })

  it('refuses stored key-derivation parameters outside safe bounds', async () => {
    await createVault(PASSPHRASE, FAST)
    simulateRestart()
    getDb().run('UPDATE vault_meta SET kdf_params = ?', JSON.stringify({ N: 2 ** 30, r: 8, p: 1 }))
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
    getDb().run('UPDATE vault_meta SET kdf_params = ?', JSON.stringify({ N: 2, r: 8, p: 1 }))
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
  })
})

describe('sessions', () => {
  it('shows a locked vault to a request without the session token', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    expect(vaultStatus(undefined)).toBe('locked')
    expect(vaultStatus('')).toBe('locked')
    expect(vaultStatus('guess')).toBe('locked')
    expect(vaultStatus(sessionToken + 'x')).toBe('locked')
    expect(vaultStatus(sessionToken)).toBe('unlocked')
  })

  it('issues a long random token and keeps only its hash in memory', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    expect(sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const state = (globalThis as Record<symbol, unknown>)[Symbol.for('remove-me.vault')] as Record<
      string,
      unknown
    >
    expect(state).toBeTruthy()
    expect(JSON.stringify(Object.values(state).map(String))).not.toContain(sessionToken)
    expect((state.dek as CryptoKey).extractable).toBe(false)
  })

  it('invalidates the previous session on a new unlock', async () => {
    const first = await createVault(PASSPHRASE, FAST)
    const second = await unlockVault({ passphrase: PASSPHRASE })
    expect(second?.sessionToken).not.toBe(first.sessionToken)
    expect(vaultStatus(first.sessionToken)).toBe('locked')
    expect(vaultStatus(second?.sessionToken)).toBe('unlocked')
  })

  it('lock clears the key for everyone', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    lockVault()
    expect(vaultStatus(sessionToken)).toBe('locked')
    expect((globalThis as Record<symbol, unknown>)[Symbol.for('remove-me.vault')]).toBeUndefined()
  })
})

describe('idle auto-lock', () => {
  it('defaults to 15 minutes', () => {
    expect(IDLE_LOCK_DEFAULT_SECONDS).toBe(900)
    expect(idleLimitMs()).toBe(15 * 60 * 1000)
  })

  it('can be shortened with REMOVE_ME_IDLE_LOCK_SECONDS and ignores nonsense', () => {
    process.env.REMOVE_ME_IDLE_LOCK_SECONDS = '2'
    expect(idleLimitMs()).toBe(2000)
    for (const bad of ['0', '-5', 'soon', '']) {
      process.env.REMOVE_ME_IDLE_LOCK_SECONDS = bad
      expect(idleLimitMs()).toBe(15 * 60 * 1000)
    }
  })

  it('locks once the limit has passed since the last activity', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const start = Date.now()
    expect(vaultStatus(sessionToken, start + idleLimitMs() - 1000)).toBe('unlocked')
    // The request above counted as activity, so the limit runs from there.
    expect(vaultStatus(sessionToken, start + idleLimitMs() + 1000)).toBe('unlocked')
    expect(vaultStatus(sessionToken, start + 3 * idleLimitMs())).toBe('locked')
    // The key is gone: the same token does not work afterwards, even "earlier".
    expect(vaultStatus(sessionToken, start)).toBe('locked')
    await expect(seal('profiles', 'p1', PERSONA)).rejects.toBeInstanceOf(VaultLockedError)
  })

  it('does not count requests without the session as activity', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const start = Date.now()
    expect(vaultStatus(undefined, start + idleLimitMs() - 1000)).toBe('locked')
    expect(vaultStatus('guess', start + idleLimitMs() - 500)).toBe('locked')
    expect(vaultStatus(sessionToken, start + idleLimitMs() + 1000)).toBe('locked')
  })
})

describe('idle auto-lock with no further request', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    process.env.REMOVE_ME_IDLE_LOCK_SECONDS = '60'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('drops the key at the limit by itself', async () => {
    await createVault(PASSPHRASE, FAST)
    vi.advanceTimersByTime(59_000)
    await expect(seal('profiles', 'p1', PERSONA)).resolves.toMatch(/^s1\./)
    vi.advanceTimersByTime(1_500)
    // Nobody asked for the status: the key went on its own.
    await expect(seal('profiles', 'p1', PERSONA)).rejects.toBeInstanceOf(VaultLockedError)
  })

  it('counts the limit from the last activity, not from the unlock', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    vi.advanceTimersByTime(40_000)
    expect(vaultStatus(sessionToken)).toBe('unlocked')
    vi.advanceTimersByTime(40_000)
    await expect(seal('profiles', 'p1', PERSONA)).resolves.toMatch(/^s1\./)
    vi.advanceTimersByTime(21_000)
    await expect(seal('profiles', 'p1', PERSONA)).rejects.toBeInstanceOf(VaultLockedError)
  })

  it('starts again for a new session after a lock', async () => {
    await createVault(PASSPHRASE, FAST)
    vi.advanceTimersByTime(50_000)
    lockVault()
    await unlockVault({ passphrase: PASSPHRASE })
    vi.advanceTimersByTime(50_000)
    // The first session's timer would have fired by now; it must not lock the second.
    await expect(seal('profiles', 'p1', PERSONA)).resolves.toMatch(/^s1\./)
    vi.advanceTimersByTime(11_000)
    await expect(seal('profiles', 'p1', PERSONA)).rejects.toBeInstanceOf(VaultLockedError)
  })
})

describe('the idle timer', () => {
  it('does not keep the server process alive', async () => {
    const spy = vi.spyOn(globalThis, 'setTimeout')
    try {
      await createVault(PASSPHRASE, FAST)
      const timers = spy.mock.results
        .map((result) => result.value as NodeJS.Timeout)
        .filter((timer) => typeof timer?.hasRef === 'function')
      expect(timers.length).toBeGreaterThan(0)
      expect(timers.every((timer) => !timer.hasRef())).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('sessionTimeLeftMs (what an open tab asks, to know when to leave)', () => {
  it('reports the time left before the idle lock', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const start = Date.now()
    vaultStatus(sessionToken, start)
    expect(sessionTimeLeftMs(sessionToken, start)).toBe(idleLimitMs())
    expect(sessionTimeLeftMs(sessionToken, start + 1000)).toBe(idleLimitMs() - 1000)
  })

  it('does not count as activity, however often it is asked', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const start = Date.now()
    vaultStatus(sessionToken, start)

    for (let asked = 1000; asked < idleLimitMs(); asked += 1000) {
      expect(sessionTimeLeftMs(sessionToken, start + asked)).toBe(idleLimitMs() - asked)
    }
    // The limit still runs from the last real request, not from the last question.
    expect(sessionTimeLeftMs(sessionToken, start + idleLimitMs())).toBeNull()
    expect(vaultStatus(sessionToken, start + idleLimitMs())).toBe('locked')
  })

  it('applies the idle lock itself once the limit has passed', async () => {
    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const start = Date.now()
    vaultStatus(sessionToken, start)

    expect(sessionTimeLeftMs(sessionToken, start + idleLimitMs() + 1)).toBeNull()
    // The key is gone, not just hidden from this question.
    expect(vaultStatus(sessionToken, start)).toBe('locked')
    await expect(seal('profiles', 'p1', PERSONA)).rejects.toBeInstanceOf(VaultLockedError)
  })

  it('tells a caller without the session nothing, and leaves the session alone', async () => {
    expect(sessionTimeLeftMs(undefined)).toBeNull() // no vault yet

    const { sessionToken } = await createVault(PASSPHRASE, FAST)
    const start = Date.now()
    vaultStatus(sessionToken, start)
    expect(sessionTimeLeftMs(undefined, start + 1000)).toBeNull()
    expect(sessionTimeLeftMs('guess', start + 1000)).toBeNull()
    expect(sessionTimeLeftMs(sessionToken, start + 1000)).toBe(idleLimitMs() - 1000)

    lockVault()
    expect(sessionTimeLeftMs(undefined)).toBeNull()
    expect(sessionTimeLeftMs(sessionToken)).toBeNull()
  })
})

describe('sealing', () => {
  it('round-trips a JSON value', async () => {
    await createVault(PASSPHRASE, FAST)
    const blob = await seal('profiles', 'p1', PERSONA)
    expect(typeof blob).toBe('string')
    expect(await openSealed('profiles', 'p1', blob)).toEqual(PERSONA)
  })

  it('produces text that does not contain the content and differs every time', async () => {
    await createVault(PASSPHRASE, FAST)
    const a = await seal('profiles', 'p1', PERSONA)
    const b = await seal('profiles', 'p1', PERSONA)
    expect(a).not.toBe(b)
    expect(a).not.toContain('Zebediah')
    expect(Buffer.from(a.split('.').at(-1) ?? '', 'base64').toString('latin1')).not.toContain(
      'Zebediah'
    )
  })

  it('refuses a blob moved to another row', async () => {
    await createVault(PASSPHRASE, FAST)
    const blob = await seal('profiles', 'p1', PERSONA)
    await expect(openSealed('profiles', 'p2', blob)).rejects.toThrow()
  })

  it('refuses a blob moved to another table', async () => {
    await createVault(PASSPHRASE, FAST)
    const blob = await seal('profiles', 'p1', PERSONA)
    await expect(openSealed('identifiers', 'p1', blob)).rejects.toThrow()
  })

  it('refuses a tampered or malformed blob', async () => {
    await createVault(PASSPHRASE, FAST)
    const blob = await seal('profiles', 'p1', PERSONA)
    const parts = blob.split('.')
    const body = parts[2]
    const flipped = (body[0] === 'A' ? 'B' : 'A') + body.slice(1)
    await expect(openSealed('profiles', 'p1', [parts[0], parts[1], flipped].join('.'))).rejects.toThrow()
    await expect(openSealed('profiles', 'p1', 'not a sealed value')).rejects.toThrow()
    await expect(openSealed('profiles', 'p1', '')).rejects.toThrow()
  })

  it('refuses an empty row ID and a value that is not JSON', async () => {
    await createVault(PASSPHRASE, FAST)
    await expect(seal('profiles', '', PERSONA)).rejects.toThrow()
    await expect(seal('profiles', 'p1', undefined)).rejects.toThrow()
  })

  it('fails with VaultLockedError when the vault is locked', async () => {
    await createVault(PASSPHRASE, FAST)
    const blob = await seal('profiles', 'p1', PERSONA)
    lockVault()
    await expect(seal('profiles', 'p1', PERSONA)).rejects.toBeInstanceOf(VaultLockedError)
    await expect(openSealed('profiles', 'p1', blob)).rejects.toBeInstanceOf(VaultLockedError)
  })

  it('opens earlier data after a restart, with the passphrase or the recovery key', async () => {
    const { recoveryKey } = await createVault(PASSPHRASE, FAST)
    const blob = await seal('profiles', 'p1', PERSONA)

    simulateRestart()
    await unlockVault({ passphrase: PASSPHRASE })
    expect(await openSealed('profiles', 'p1', blob)).toEqual(PERSONA)

    simulateRestart()
    await unlockVault({ recoveryKey })
    expect(await openSealed('profiles', 'p1', blob)).toEqual(PERSONA)
  })

  it('binds the blob to the key version', async () => {
    await createVault(PASSPHRASE, FAST)
    const blob = await seal('profiles', 'p1', PERSONA)
    const state = (globalThis as Record<symbol, unknown>)[Symbol.for('remove-me.vault')] as {
      keyVersion: number
    }
    state.keyVersion = 2
    const error = await openSealed('profiles', 'p1', blob).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(VaultLockedError)
    state.keyVersion = 1
    expect(await openSealed('profiles', 'p1', blob)).toEqual(PERSONA)
  })

  it('binds the wrapped key to the key version', async () => {
    await createVault(PASSPHRASE, FAST)
    simulateRestart()
    getDb().run('UPDATE vault_meta SET key_version = 2')
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
  })
})
