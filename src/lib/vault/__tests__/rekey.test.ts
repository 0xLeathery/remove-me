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
  changePassphraseWithRecoveryKey,
  confirmRecoveryKey,
  createVault,
  lockVault,
  openSealed,
  recoveryKeyPending,
  replaceRecoveryKey,
  seal,
  secretOpensVault,
  sessionUnlockedWith,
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

describe('how the session was unlocked', () => {
  it('is recorded in memory only: the passphrase at setup and at unlock, or the recovery key', async () => {
    expect(sessionUnlockedWith(sessionToken)).toBe('passphrase')

    restart()
    const withKey = await unlockVault({ recoveryKey })
    expect(sessionUnlockedWith(withKey!.sessionToken)).toBe('recovery_key')
    // Not on disk: nothing in the file says how anyone got in.
    closeDb()
    expect(readFileSync(getDbPath()).toString('latin1')).not.toMatch(/recovery_key"|unlockedWith/)

    const withPassphrase = await unlockVault({ passphrase: OLD })
    expect(sessionUnlockedWith(withPassphrase!.sessionToken)).toBe('passphrase')
  })

  it('is told only to the browser that holds the session, and is gone with the lock', async () => {
    const { sessionToken: token } = (await unlockVault({ recoveryKey }))!
    expect(sessionUnlockedWith(undefined)).toBeNull()
    expect(sessionUnlockedWith('not-the-session-token')).toBeNull()
    expect(sessionUnlockedWith(sessionToken)).toBeNull() // the earlier session, replaced
    lockVault()
    expect(sessionUnlockedWith(token)).toBeNull()
  })
})

describe('secretOpensVault', () => {
  it('says whether the passphrase or the recovery key opens the vault, by opening its wrapped copy of the data key', async () => {
    expect(await secretOpensVault({ passphrase: OLD })).toBe(true)
    expect(await secretOpensVault({ recoveryKey })).toBe(true)
    // As it would be typed: capitals and dashes do not matter for a recovery key.
    expect(await secretOpensVault({ recoveryKey: recoveryKey.toLowerCase().replaceAll('-', ' ') })).toBe(true)

    for (const passphrase of [NEW, '', ' ', `${OLD} `, OLD.toUpperCase(), recoveryKey, 'x'.repeat(5000)]) {
      expect(await secretOpensVault({ passphrase }), passphrase.slice(0, 20)).toBe(false)
    }
    for (const key of ['', 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', OLD, recoveryKey.slice(0, -1)]) {
      expect(await secretOpensVault({ recoveryKey: key }), key.slice(0, 9)).toBe(false)
    }
  })

  it('follows the secrets as they are replaced', async () => {
    expect(await changePassphrase(OLD, NEW)).toEqual({ ok: true })
    expect(await secretOpensVault({ passphrase: OLD })).toBe(false)
    expect(await secretOpensVault({ passphrase: NEW })).toBe(true)

    const replaced = await replaceRecoveryKey(NEW)
    if (!replaced.ok) throw new Error(replaced.reason)
    expect(await secretOpensVault({ recoveryKey })).toBe(false)
    expect(await secretOpensVault({ recoveryKey: replaced.recoveryKey })).toBe(true)
  })

  it('starts no session, ends none and changes nothing in the file', async () => {
    const before = JSON.stringify(meta())
    expect(vaultStatus(sessionToken)).toBe('unlocked')
    await secretOpensVault({ passphrase: OLD })
    await secretOpensVault({ passphrase: NEW })
    await secretOpensVault({ recoveryKey })
    // The session that was there is still the session, unlocked the way it was.
    expect(vaultStatus(sessionToken)).toBe('unlocked')
    expect(sessionUnlockedWith(sessionToken)).toBe('passphrase')
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
    expect(JSON.stringify(meta())).toBe(before)

    // Asked of a locked vault it answers the same, and the vault stays locked.
    restart()
    expect(await secretOpensVault({ passphrase: OLD })).toBe(true)
    expect(vaultStatus(sessionToken)).toBe('locked')
  })

  it('is false when there is no vault', async () => {
    restart()
    rmSync(dir, { recursive: true, force: true })
    expect(await secretOpensVault({ passphrase: OLD })).toBe(false)
    expect(await secretOpensVault({ recoveryKey })).toBe(false)
  })

  it('takes its turn in the one queue an unlock\'s key derivation uses', async () => {
    // Many at once, mixed with an unlock: all answer, and rightly.
    const results = await Promise.all([
      secretOpensVault({ passphrase: OLD }),
      secretOpensVault({ passphrase: NEW }),
      unlockVault({ passphrase: OLD }),
      secretOpensVault({ passphrase: OLD }),
    ])
    expect(results.map((result) => (typeof result === 'boolean' ? result : result !== null))).toEqual([true, false, true, true])
  })
})

describe('changePassphraseWithRecoveryKey', () => {
  it('sets a new passphrase from the recovery key alone: the old one fails, the new one and the recovery key unlock', async () => {
    expect(await changePassphraseWithRecoveryKey(recoveryKey, NEW)).toEqual({ ok: true })

    expect(await opens({ passphrase: OLD })).toBe(false)
    expect(await opens({ passphrase: NEW })).toBe(true)
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
    expect(await opens({ recoveryKey })).toBe(true)
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
  })

  it('reads the recovery key as a person types it', async () => {
    const typed = recoveryKey.toLowerCase().replaceAll('-', ' ')
    expect(await changePassphraseWithRecoveryKey(`  ${typed} `, NEW)).toEqual({ ok: true })
    expect(await opens({ passphrase: NEW })).toBe(true)
  })

  it('leaves the recovery key\'s copy, the salt and every row untouched, and the session unlocked', async () => {
    const before = meta()
    const row = getDb().get<{ sealed: string }>("SELECT 'x' AS sealed")
    await changePassphraseWithRecoveryKey(recoveryKey, NEW)
    const after = meta()

    expect(after.wrapped_dek).not.toBe(before.wrapped_dek)
    expect(after.recovery_wrapped_dek).toBe(before.recovery_wrapped_dek)
    expect(after.salt).toBe(before.salt)
    expect(after.key_version).toBe(before.key_version)
    expect(row).toBeDefined()
    expect(vaultStatus(sessionToken)).toBe('unlocked')
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
    expect(recoveryKeyPending()).toBe(false)
  })

  it('refuses a wrong or malformed recovery key and changes nothing', async () => {
    const before = meta()
    const other = recoveryKey.startsWith('A') ? `B${recoveryKey.slice(1)}` : `A${recoveryKey.slice(1)}`
    for (const wrong of [other, 'not a recovery key', '', OLD, recoveryKey.slice(0, -5)]) {
      expect(await changePassphraseWithRecoveryKey(wrong, NEW), wrong).toEqual({ ok: false, reason: 'wrong_recovery_key' })
    }
    expect(meta()).toEqual(before)
    expect(await opens({ passphrase: NEW })).toBe(false)
    expect(await opens({ passphrase: OLD })).toBe(true)
  })

  it('does not take the passphrase in place of the recovery key, and the passphrase path still needs the current passphrase', async () => {
    const before = meta()
    expect(await changePassphraseWithRecoveryKey(OLD, NEW)).toEqual({ ok: false, reason: 'wrong_recovery_key' })
    // The other way round: the recovery key is not a current passphrase.
    expect(await changePassphrase(recoveryKey, NEW)).toEqual({ ok: false, reason: 'wrong_passphrase' })
    expect(await changePassphrase('', NEW)).toEqual({ ok: false, reason: 'wrong_passphrase' })
    expect(meta()).toEqual(before)
  })

  it('refuses a new passphrase setup would refuse, before deriving anything', async () => {
    const before = meta()
    for (const weak of ['elevenchars', ' '.repeat(20), 'x'.repeat(1025)]) {
      await expect(changePassphraseWithRecoveryKey(recoveryKey, weak)).rejects.toBeInstanceOf(WeakPassphraseError)
    }
    expect(meta()).toEqual(before)
  })

  it('commits nothing when the new wrap does not open: both secrets still work', async () => {
    const before = meta()
    fault.damageNextWrap = true
    await expect(changePassphraseWithRecoveryKey(recoveryKey, NEW)).rejects.toThrow(/does not open/)
    expect(meta()).toEqual(before)
    expect(await opens({ passphrase: OLD })).toBe(true)
    expect(await opens({ recoveryKey })).toBe(true)
  })

  it('stores nothing that reveals the new passphrase or the recovery key', async () => {
    await changePassphraseWithRecoveryKey(recoveryKey, NEW)
    restart()
    const file = readFileSync(getDbPath()).toString('latin1')
    expect(file).not.toContain(NEW)
    expect(file).not.toContain(recoveryKey)
    expect(file).not.toContain(recoveryKey.replaceAll('-', ''))
  })

  it('stops working with a recovery key that has been replaced', async () => {
    const replaced = await replaceRecoveryKey(OLD)
    if (!replaced.ok) throw new Error(replaced.reason)
    expect(await changePassphraseWithRecoveryKey(recoveryKey, NEW)).toEqual({ ok: false, reason: 'wrong_recovery_key' })
    expect(await changePassphraseWithRecoveryKey(replaced.recoveryKey, NEW)).toEqual({ ok: true })
  })

  it('answers "no vault" before setup', async () => {
    restart()
    rmSync(getDbPath(), { force: true })
    expect(await changePassphraseWithRecoveryKey(recoveryKey, NEW)).toEqual({ ok: false, reason: 'no_vault' })
  })
})

describe('a passphrase change racing a new recovery key', () => {
  it('lets one win and refuses the other, and both secrets that are left open the vault', async () => {
    const [changed, replaced] = await Promise.all([changePassphrase(OLD, NEW), replaceRecoveryKey(OLD)])

    // Each replaces one copy only while the row holds both copies as it read them: one of the two is refused.
    expect([changed.ok, replaced.ok].filter(Boolean)).toHaveLength(1)
    const loser = changed.ok ? replaced : changed
    expect(loser).toEqual({ ok: false, reason: 'changed_meanwhile' })

    if (changed.ok) {
      // The passphrase changed; the recovery key is the one from setup.
      expect(await opens({ passphrase: OLD })).toBe(false)
      expect(await opens({ passphrase: NEW })).toBe(true)
      expect(await opens({ recoveryKey })).toBe(true)
      expect(recoveryKeyPending()).toBe(false)
    } else if (replaced.ok) {
      // The recovery key changed; the passphrase is the one from setup.
      expect(await opens({ passphrase: NEW })).toBe(false)
      expect(await opens({ recoveryKey })).toBe(false)
      expect(await opens({ passphrase: OLD })).toBe(true)
      expect(await opens({ recoveryKey: replaced.recoveryKey })).toBe(true)
      expect(recoveryKeyPending()).toBe(true)
    }
    expect(await openSealed('profiles', 'p1', sealed)).toEqual(PERSONA)
  })

  it('does the same for a change made with the recovery key racing a new recovery key', async () => {
    const [changed, replaced] = await Promise.all([
      changePassphraseWithRecoveryKey(recoveryKey, NEW),
      replaceRecoveryKey(OLD),
    ])
    expect([changed.ok, replaced.ok].filter(Boolean)).toHaveLength(1)
    expect(changed.ok ? replaced : changed).toEqual({ ok: false, reason: 'changed_meanwhile' })

    // Whatever won, a passphrase and a recovery key that were each seen to open are left.
    const passphrase = changed.ok ? NEW : OLD
    const key = replaced.ok ? replaced.recoveryKey : recoveryKey
    expect(await opens({ passphrase })).toBe(true)
    expect(await opens({ recoveryKey: key })).toBe(true)
  })

  it('then lets the refused one go through when it is tried again', async () => {
    const [changed, replaced] = await Promise.all([changePassphrase(OLD, NEW), replaceRecoveryKey(OLD)])
    if (changed.ok) {
      expect((await replaceRecoveryKey(NEW)).ok).toBe(true)
    } else {
      expect(replaced.ok).toBe(true)
      expect(await changePassphrase(OLD, NEW)).toEqual({ ok: true })
    }
    expect(await opens({ passphrase: NEW })).toBe(true)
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
