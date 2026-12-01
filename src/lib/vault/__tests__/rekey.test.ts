/**
 * Changing the passphrase and replacing the recovery key. Both re-wrap the
 * data key; neither re-encrypts a row, and neither may ever leave
 * `vault_meta` in a state that nothing opens.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Lets one test make the next wrap come out damaged, as a fault would.
const fault = vi.hoisted(() => ({ damageNextWrap: false }))

vi.mock('@/lib/crypto/encryption', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/crypto/encryption')>()
  return {
    ...actual,
    encryptBytes: async (...args: Parameters<typeof actual.encryptBytes>) => {
      const sealed = await actual.encryptBytes(...args)
      if (!fault.damageNextWrap) return sealed
      fault.damageNextWrap = false
      // Same shape, different bytes: it will not open.
      const other = await actual.encryptBytes(new Uint8Array(32), args[1], 'somewhere-else')
      return { ...sealed, ciphertext: other.ciphertext }
    },
  }
})

import { closeDb, getDb, getDbPath } from '@/lib/db'
import {
  WeakPassphraseError,
  changePassphrase,
  confirmRecoveryKey,
  createVault,
  lockVault,
  openSealed,
  recoveryKeyPending,
  replaceRecoveryKey,
  seal,
  unlockVault,
  vaultStatus,
} from '../core'

const OLD = 'correct horse battery staple'
const NEW = 'wombat lantern harbour 73'
const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }
const PERSONA = { firstName: 'Zebediah', lastName: 'Quartermaine' }

let dir: string
const savedDir = process.env.REMOVE_ME_DATA_DIR

interface Meta {
  kdf_params: string
  salt: string
  wrapped_dek: string
  recovery_wrapped_dek: string
  key_version: number
}

function meta(): Meta {
  return getDb().get<Meta>(
    'SELECT kdf_params, salt, wrapped_dek, recovery_wrapped_dek, key_version FROM vault_meta WHERE id = 1'
  )!
}

/** What a server restart does: memory is gone, the file stays. */
function restart() {
  lockVault()
  closeDb()
}

async function opens(secret: { passphrase: string } | { recoveryKey: string }): Promise<boolean> {
  restart()
  return (await unlockVault(secret)) !== null
}

let recoveryKey: string
let sessionToken: string
let sealed: string

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-rekey-'))
  process.env.REMOVE_ME_DATA_DIR = dir
  fault.damageNextWrap = false
  ;({ recoveryKey, sessionToken } = await createVault(OLD, FAST))
  confirmRecoveryKey()
  sealed = await seal('profiles', 'p1', PERSONA)
})

afterEach(() => {
  lockVault()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
  if (savedDir === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedDir
})

describe('changePassphrase', () => {
  it('refuses a wrong current passphrase and changes nothing', async () => {
    const before = meta()
    expect(await changePassphrase('not the passphrase at all', NEW)).toEqual({ ok: false, reason: 'wrong_passphrase' })
    expect(meta()).toEqual(before)
    expect(await opens({ passphrase: NEW })).toBe(false)
    expect(await opens({ passphrase: OLD })).toBe(true)
  })

  it('refuses a new passphrase setup would refuse, before deriving anything', async () => {
    const before = meta()
    for (const weak of ['elevenchars', ' '.repeat(20), 'x'.repeat(1025)]) {
      await expect(changePassphrase(OLD, weak)).rejects.toBeInstanceOf(WeakPassphraseError)
    }
    expect(meta()).toEqual(before)
  })

  it('says so when the new passphrase is the current one', async () => {
    const before = meta()
    expect(await changePassphrase(OLD, OLD)).toEqual({ ok: false, reason: 'unchanged' })
    expect(meta()).toEqual(before)
  })

  it('makes the old passphrase fail and the new one unlock, with the data intact', async () => {
    expect(await changePassphrase(OLD, NEW)).toEqual({ ok: true })

    expect(await opens({ passphrase: OLD })).toBe(false)
    expect(await opens({ passphrase: NEW })).toBe(true)
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
  })

  it('leaves the recovery key working, its wrap and the salt untouched', async () => {
    const before = meta()
    await changePassphrase(OLD, NEW)
    const after = meta()

    expect(after.recovery_wrapped_dek).toBe(before.recovery_wrapped_dek)
    expect(after.salt).toBe(before.salt)
    expect(after.key_version).toBe(before.key_version)
    expect(after.wrapped_dek).not.toBe(before.wrapped_dek)

    expect(await opens({ recoveryKey })).toBe(true)
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
  })

  it('re-encrypts no row and keeps the session unlocked', async () => {
    getDb().run(
      "INSERT INTO settings (key, value, sealed, updated_at) VALUES ('probe', NULL, ?, 'now')",
      await seal('settings', 'probe', { note: 'kept' })
    )
    const rows = JSON.stringify(getDb().all('SELECT * FROM settings ORDER BY key'))

    await changePassphrase(OLD, NEW)

    expect(JSON.stringify(getDb().all('SELECT * FROM settings ORDER BY key'))).toBe(rows)
    expect(vaultStatus(sessionToken)).toBe('unlocked')
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
  })

  it('keeps the scrypt settings and records the normalisation rule with them', async () => {
    await changePassphrase(OLD, NEW)
    expect(JSON.parse(meta().kdf_params)).toEqual({ ...FAST.kdfParams, normalisation: 'NFKC' })
  })

  it('normalises the new passphrase as setup does (NFKC)', async () => {
    const composed = 'café wombat lantern' // é as one code point
    const decomposed = 'café wombat lantern' // e + combining acute
    expect(await changePassphrase(OLD, decomposed)).toEqual({ ok: true })
    expect(await opens({ passphrase: composed })).toBe(true)
  })

  it('records the normalisation for a vault made before it was recorded', async () => {
    getDb().run('UPDATE vault_meta SET kdf_params = ? WHERE id = 1', JSON.stringify(FAST.kdfParams))
    expect(await changePassphrase(OLD, NEW)).toEqual({ ok: true })
    expect(JSON.parse(meta().kdf_params).normalisation).toBe('NFKC')
    expect(await opens({ passphrase: NEW })).toBe(true)
  })

  it('stores nothing that reveals the new passphrase', async () => {
    await changePassphrase(OLD, NEW)
    closeDb()
    const file = readFileSync(getDbPath()).toString('latin1')
    expect(file).not.toContain(NEW)
    expect(file).not.toContain(OLD)
  })

  it('commits nothing when the new wrap does not open', async () => {
    const before = meta()
    fault.damageNextWrap = true
    await expect(changePassphrase(OLD, NEW)).rejects.toThrow(/does not open/)
    expect(meta()).toEqual(before)
    expect(await opens({ passphrase: OLD })).toBe(true)
  })

  it('lets one of two simultaneous changes win, and never leaves the vault without a passphrase', async () => {
    const other = 'echidna paddock quartz 19'
    const results = await Promise.all([changePassphrase(OLD, NEW), changePassphrase(OLD, other)])

    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.find((result) => !result.ok)).toEqual({ ok: false, reason: 'changed_meanwhile' })
    const winner = results[0].ok ? NEW : other
    const loser = results[0].ok ? other : NEW
    expect(await opens({ passphrase: winner })).toBe(true)
    expect(await opens({ passphrase: loser })).toBe(false)
    expect(await opens({ passphrase: OLD })).toBe(false)
    expect(await opens({ recoveryKey })).toBe(true)
  })

  it('answers "no vault" before setup', async () => {
    restart()
    rmSync(getDbPath(), { force: true })
    expect(await changePassphrase(OLD, NEW)).toEqual({ ok: false, reason: 'no_vault' })
  })
})

describe('replaceRecoveryKey', () => {
  it('refuses a wrong passphrase and changes nothing', async () => {
    const before = meta()
    expect(await replaceRecoveryKey('not the passphrase at all')).toEqual({ ok: false, reason: 'wrong_passphrase' })
    expect(meta()).toEqual(before)
    expect(recoveryKeyPending()).toBe(false)
    expect(await opens({ recoveryKey })).toBe(true)
  })

  it('returns a new key: the old one fails, the new one unlocks, the data is intact', async () => {
    const result = await replaceRecoveryKey(OLD)
    if (!result.ok) throw new Error(result.reason)

    expect(result.recoveryKey).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/)
    expect(result.recoveryKey).not.toBe(recoveryKey)
    expect(await opens({ recoveryKey })).toBe(false)
    expect(await opens({ recoveryKey: result.recoveryKey })).toBe(true)
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
  })

  it('leaves the passphrase working and its wrap untouched', async () => {
    const before = meta()
    await replaceRecoveryKey(OLD)
    const after = meta()

    expect(after.wrapped_dek).toBe(before.wrapped_dek)
    expect(after.salt).toBe(before.salt)
    expect(after.kdf_params).toBe(before.kdf_params)
    expect(after.recovery_wrapped_dek).not.toBe(before.recovery_wrapped_dek)
    expect(await opens({ passphrase: OLD })).toBe(true)
  })

  it('marks the new key as not yet confirmed, until the person says it is saved', async () => {
    expect(recoveryKeyPending()).toBe(false)
    await replaceRecoveryKey(OLD)
    expect(recoveryKeyPending()).toBe(true)

    // The mark is in the file: it is still there after a restart.
    restart()
    expect(recoveryKeyPending()).toBe(true)

    confirmRecoveryKey()
    expect(recoveryKeyPending()).toBe(false)
  })

  it('keeps the mark when a key that was never confirmed is replaced', async () => {
    await replaceRecoveryKey(OLD)
    await replaceRecoveryKey(OLD)
    expect(recoveryKeyPending()).toBe(true)
    expect(getDb().all("SELECT key FROM settings WHERE key = 'recovery_key_pending'")).toHaveLength(1)
  })

  it('never stores the key in the clear, and keeps the session unlocked', async () => {
    const result = await replaceRecoveryKey(OLD)
    if (!result.ok) throw new Error(result.reason)
    expect(vaultStatus(sessionToken)).toBe('unlocked')

    closeDb()
    const file = readFileSync(getDbPath()).toString('latin1')
    expect(file).not.toContain(result.recoveryKey)
    expect(file).not.toContain(result.recoveryKey.replace(/-/g, ''))
  })

  it('commits nothing when the new wrap does not open', async () => {
    const before = meta()
    fault.damageNextWrap = true
    await expect(replaceRecoveryKey(OLD)).rejects.toThrow(/does not open/)
    expect(meta()).toEqual(before)
    expect(recoveryKeyPending()).toBe(false)
    expect(await opens({ recoveryKey })).toBe(true)
  })

  it('works after a passphrase change, with the new passphrase only', async () => {
    await changePassphrase(OLD, NEW)
    expect(await replaceRecoveryKey(OLD)).toEqual({ ok: false, reason: 'wrong_passphrase' })
    const result = await replaceRecoveryKey(NEW)
    if (!result.ok) throw new Error(result.reason)
    expect(await opens({ recoveryKey: result.recoveryKey })).toBe(true)
    expect(await opens({ passphrase: NEW })).toBe(true)
  })
})
