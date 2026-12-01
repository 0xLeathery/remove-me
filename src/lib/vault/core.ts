/**
 * The vault: setup, unlock, lock, session checking and sealing.
 *
 * This module has no dependency on Next.js, so it can be unit-tested.
 * App code should import from `@/lib/vault` (index.ts), which adds the
 * session cookie and the `requireUnlocked()` guards on top of this.
 *
 * How it works:
 * - A random 32-byte data key (DEK) seals every row. It is stored only in
 *   wrapped form: once under a key derived from the passphrase (scrypt) and
 *   once under a key derived from the recovery key. Opening the wrapper is
 *   the passphrase check; no other verifier is stored.
 * - While unlocked, the DEK lives in server memory as a non-extractable
 *   `CryptoKey` on `globalThis`, next to a hash of the session token and the
 *   time of the last request from that session.
 * - The key is dropped after the idle limit: by the next request that looks
 *   (`vaultStatus`, `sessionTimeLeftMs`), or by a timer when none comes.
 */
import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { decryptBytes, encryptBytes } from '@/lib/crypto/encryption'
import { importAesKey } from '@/lib/crypto/keys'
import type { EncryptedData } from '@/lib/crypto/types'
import { dbFileExists, getDb } from '@/lib/db'
import {
  DEFAULT_NORMALISATION,
  DEFAULT_SCRYPT_PARAMS,
  KDF_NAME,
  SALT_BYTES,
  derivePassphraseKek,
  deriveRecoveryKek,
  normalisePassphrase,
  parseKdfParams,
  validateScryptParams,
  type KdfParams,
  type NormalisationForm,
  type ScryptParams,
} from './kdf'
import { generateRecoveryKey, parseRecoveryKey } from './recovery-key'

export const PASSPHRASE_MIN_LENGTH = 12
/** Generous, but stops a huge input being fed to the key derivation. */
export const PASSPHRASE_MAX_LENGTH = 1024
export const IDLE_LOCK_DEFAULT_SECONDS = 15 * 60

const KEY_VERSION = 1
const DEK_BYTES = 32
const SEALED_PREFIX = 's1'
/**
 * `settings` row present from the moment a vault is created until the user
 * confirms that the recovery key has been saved. A vault made before this
 * was recorded has no such row and counts as confirmed.
 */
const RECOVERY_PENDING_KEY = 'recovery_key_pending'

export type VaultStatus = 'uninitialised' | 'locked' | 'unlocked'

/** Tables that have a `sealed` column. */
export type SealedTable = 'profiles' | 'identifiers' | 'requests' | 'request_events' | 'settings'

export class VaultLockedError extends Error {
  constructor() {
    super('The vault is locked')
    this.name = 'VaultLockedError'
  }
}

export class VaultExistsError extends Error {
  constructor() {
    super('A vault already exists')
    this.name = 'VaultExistsError'
  }
}

/** Why a passphrase cannot be used for a new vault. */
export type PassphraseProblem = 'blank' | 'too_short' | 'too_long'

export class WeakPassphraseError extends Error {
  constructor(readonly problem: PassphraseProblem) {
    super(
      problem === 'blank'
        ? 'The passphrase must not be only spaces'
        : `The passphrase must be ${PASSPHRASE_MIN_LENGTH} to ${PASSPHRASE_MAX_LENGTH} characters`
    )
    this.name = 'WeakPassphraseError'
  }
}

interface UnlockedState {
  dek: CryptoKey
  keyVersion: number
  /** SHA-256 of the session token. The token itself is only in the cookie. */
  sessionTokenHash: Buffer
  /** Time of the last request that presented the session token (ms). */
  lastActivity: number
  /** Drops the key at the idle limit when no request comes to do it. */
  idleTimer?: NodeJS.Timeout
}

const SLOT = Symbol.for('remove-me.vault')
const store = globalThis as { [SLOT]?: UnlockedState }

interface VaultMetaRow {
  kdf: string
  kdf_params: string
  salt: string
  wrapped_dek: string
  recovery_wrapped_dek: string
  key_version: number
}

function readMeta(): VaultMetaRow | undefined {
  if (!dbFileExists()) return undefined
  return getDb().get<VaultMetaRow>(
    'SELECT kdf, kdf_params, salt, wrapped_dek, recovery_wrapped_dek, key_version FROM vault_meta WHERE id = 1'
  )
}

/**
 * Whether a vault has been set up. Does not create the database file when
 * there is none.
 */
export function vaultExists(): boolean {
  return readMeta() !== undefined
}

/** Idle time before auto-lock: `REMOVE_ME_IDLE_LOCK_SECONDS`, default 15 minutes. */
export function idleLimitMs(): number {
  const configured = Number(process.env.REMOVE_ME_IDLE_LOCK_SECONDS)
  const seconds =
    Number.isFinite(configured) && configured > 0 ? configured : IDLE_LOCK_DEFAULT_SECONDS
  return seconds * 1000
}

function hashToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest()
}

function wrapContext(column: 'wrapped_dek' | 'recovery_wrapped_dek', keyVersion: number): string {
  return `vault_meta:${column}:${keyVersion}`
}

/**
 * The length that counts, at setup and at unlock alike: characters (code
 * points) after normalisation, so the same passphrase has the same length
 * however it was typed.
 */
function passphraseLength(passphrase: string, form: NormalisationForm): number {
  return Array.from(normalisePassphrase(passphrase, form)).length
}

/**
 * Checks a passphrase for a new vault.
 *
 * @returns what is wrong with it, or `null` when it can be used
 */
export function passphraseProblem(passphrase: string): PassphraseProblem | null {
  if (/^\s*$/u.test(normalisePassphrase(passphrase, DEFAULT_NORMALISATION))) return 'blank'
  const length = passphraseLength(passphrase, DEFAULT_NORMALISATION)
  if (length < PASSPHRASE_MIN_LENGTH) return 'too_short'
  if (length > PASSPHRASE_MAX_LENGTH) return 'too_long'
  return null
}

/**
 * Arranges for the key to be dropped once `state` has been idle for the
 * limit, even if no request ever arrives to notice. Activity does not reset
 * the timer; when it fires early it sets itself again for the time left.
 * The timer is unref'd, so it never keeps the server process alive.
 */
function scheduleIdleLock(state: UnlockedState, delayMs: number = idleLimitMs()): void {
  clearTimeout(state.idleTimer)
  state.idleTimer = setTimeout(() => {
    // A newer session has its own timer.
    if (store[SLOT] !== state) return
    const left = idleLimitMs() - (Date.now() - state.lastActivity)
    if (left <= 0) lockVault()
    else scheduleIdleLock(state, left)
    // Node treats a delay above 2^31 - 1 ms as 1 ms.
  }, Math.min(delayMs, 2 ** 31 - 1))
  state.idleTimer.unref()
}

/** Starts a session on an unlocked key, replacing any earlier session. */
function startSession(dek: CryptoKey, keyVersion: number): string {
  const sessionToken = randomBytes(32).toString('base64url')
  clearTimeout(store[SLOT]?.idleTimer)
  const state: UnlockedState = {
    dek,
    keyVersion,
    sessionTokenHash: hashToken(sessionToken),
    lastActivity: Date.now(),
  }
  store[SLOT] = state
  scheduleIdleLock(state)
  return sessionToken
}

/**
 * Creates the vault and leaves it unlocked.
 *
 * @returns the recovery key (show it once; it is not stored) and the session
 *   token to put in the session cookie.
 * @throws WeakPassphraseError when the passphrase is too short, too long or only whitespace
 * @throws VaultExistsError when a vault already exists (it is left untouched)
 */
export async function createVault(
  passphrase: string,
  options: { kdfParams?: ScryptParams } = {}
): Promise<{ recoveryKey: string; sessionToken: string }> {
  const problem = passphraseProblem(passphrase)
  if (problem) throw new WeakPassphraseError(problem)
  if (vaultExists()) throw new VaultExistsError()

  const scryptParams = validateScryptParams(options.kdfParams ?? DEFAULT_SCRYPT_PARAMS)
  if (!scryptParams) throw new Error('Unusable key-derivation parameters')
  const params: KdfParams = { ...scryptParams, normalisation: DEFAULT_NORMALISATION }

  const salt = new Uint8Array(randomBytes(SALT_BYTES))
  const rawDek = new Uint8Array(randomBytes(DEK_BYTES))
  const recovery = generateRecoveryKey()

  try {
    const passphraseKek = await derivePassphraseKek(passphrase, salt, params, params.normalisation)
    const recoveryKek = await deriveRecoveryKek(recovery.bytes, salt)
    const wrapped = await encryptBytes(
      rawDek,
      passphraseKek,
      wrapContext('wrapped_dek', KEY_VERSION)
    )
    const recoveryWrapped = await encryptBytes(
      rawDek,
      recoveryKek,
      wrapContext('recovery_wrapped_dek', KEY_VERSION)
    )
    const dek = await importAesKey(rawDek)

    // The key derivation above yields to other requests. The single-row
    // rule on vault_meta makes sure only one setup can ever be stored.
    if (vaultExists()) throw new VaultExistsError()
    const db = getDb()
    const now = new Date().toISOString()
    db.transaction(() => {
      db.run(
        `INSERT INTO vault_meta
           (id, kdf, kdf_params, salt, wrapped_dek, recovery_wrapped_dek, key_version, created_at)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
        KDF_NAME,
        JSON.stringify(params),
        Buffer.from(salt).toString('base64'),
        JSON.stringify(wrapped),
        JSON.stringify(recoveryWrapped),
        KEY_VERSION,
        now
      )
      // The recovery key is about to be shown, once. Until the user says it
      // is saved, the vault remembers that nobody has confirmed it.
      db.run(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)',
        RECOVERY_PENDING_KEY,
        '1',
        now
      )
    })

    return { recoveryKey: recovery.text, sessionToken: startSession(dek, KEY_VERSION) }
  } finally {
    rawDek.fill(0)
    recovery.bytes.fill(0)
  }
}

/**
 * Whether the vault's recovery key was shown but never confirmed as saved
 * (the setup page was left or reloaded at that step). Does not create the
 * database file, and is false when there is no vault.
 */
export function recoveryKeyPending(): boolean {
  if (!vaultExists()) return false
  return (
    getDb().get('SELECT 1 AS pending FROM settings WHERE key = ?', RECOVERY_PENDING_KEY) !== undefined
  )
}

/** Records that the user has saved the recovery key. Callers check the session first. */
export function confirmRecoveryKey(): void {
  if (!vaultExists()) return
  getDb().run('DELETE FROM settings WHERE key = ?', RECOVERY_PENDING_KEY)
}

function parseWrapped(json: string): EncryptedData | null {
  try {
    const value = JSON.parse(json) as Partial<EncryptedData>
    if (typeof value.ciphertext === 'string' && typeof value.iv === 'string') {
      return { ciphertext: value.ciphertext, iv: value.iv }
    }
  } catch {}
  return null
}

async function unwrapDek(
  wrappedJson: string,
  kek: CryptoKey,
  context: string
): Promise<CryptoKey | null> {
  const wrapped = parseWrapped(wrappedJson)
  if (!wrapped) return null
  let rawDek: Uint8Array
  try {
    rawDek = await decryptBytes(wrapped, kek, context)
  } catch {
    // Wrong passphrase or recovery key, or a damaged file.
    return null
  }
  try {
    return await importAesKey(rawDek)
  } catch {
    return null
  } finally {
    rawDek.fill(0)
  }
}

/**
 * Unlocks the vault with the passphrase or the recovery key.
 *
 * @returns the new session token, or `null` when the secret is wrong (or
 *   there is no vault). A failed attempt does not affect a current session;
 *   a successful one replaces it.
 */
export async function unlockVault(
  secret: { passphrase: string } | { recoveryKey: string }
): Promise<{ sessionToken: string } | null> {
  const meta = readMeta()
  if (!meta || meta.kdf !== KDF_NAME) return null

  const salt = new Uint8Array(Buffer.from(meta.salt, 'base64'))
  let dek: CryptoKey | null = null

  if ('passphrase' in secret) {
    let params: KdfParams | null = null
    try {
      params = parseKdfParams(JSON.parse(meta.kdf_params))
    } catch {}
    if (!params) return null
    // Measured as at setup, so a passphrase setup accepted is never turned away here.
    if (passphraseLength(secret.passphrase, params.normalisation) > PASSPHRASE_MAX_LENGTH) return null
    const kek = await derivePassphraseKek(secret.passphrase, salt, params, params.normalisation)
    dek = await unwrapDek(meta.wrapped_dek, kek, wrapContext('wrapped_dek', meta.key_version))
  } else {
    const recoveryBytes = parseRecoveryKey(secret.recoveryKey)
    if (!recoveryBytes) return null
    try {
      const kek = await deriveRecoveryKek(recoveryBytes, salt)
      dek = await unwrapDek(
        meta.recovery_wrapped_dek,
        kek,
        wrapContext('recovery_wrapped_dek', meta.key_version)
      )
    } finally {
      recoveryBytes.fill(0)
    }
  }

  if (!dek) return null
  return { sessionToken: startSession(dek, meta.key_version) }
}

/** Forgets the key and the session. Safe to call when already locked. */
export function lockVault(): void {
  clearTimeout(store[SLOT]?.idleTimer)
  delete store[SLOT]
}

/**
 * The vault's state as seen by a request carrying `sessionToken` (the value
 * of the session cookie, if any).
 *
 * - Applies the idle auto-lock first.
 * - A request without the matching token sees `locked`, even while the key
 *   is in memory for someone else's session.
 * - A matching request counts as activity and restarts the idle timer.
 */
export function vaultStatus(sessionToken: string | undefined, now: number = Date.now()): VaultStatus {
  if (!vaultExists()) {
    lockVault()
    return 'uninitialised'
  }

  const state = store[SLOT]
  if (!state) return 'locked'

  if (now - state.lastActivity >= idleLimitMs()) {
    lockVault()
    return 'locked'
  }

  if (!sessionToken) return 'locked'
  if (!timingSafeEqual(hashToken(sessionToken), state.sessionTokenHash)) return 'locked'

  state.lastActivity = now
  return 'unlocked'
}

/**
 * How long the session behind `sessionToken` has before the idle auto-lock,
 * in milliseconds, or `null` when the vault is not unlocked for that token.
 *
 * This is the question a page left open asks to know when to leave for the
 * unlock screen. Unlike `vaultStatus` it never counts as activity, so asking
 * cannot keep the vault open. It applies the idle auto-lock the same way,
 * and a caller without the matching token gets `null` in every state.
 */
export function sessionTimeLeftMs(
  sessionToken: string | undefined,
  now: number = Date.now()
): number | null {
  if (!vaultExists()) {
    lockVault()
    return null
  }

  const state = store[SLOT]
  if (!state) return null

  const left = idleLimitMs() - (now - state.lastActivity)
  if (left <= 0) {
    lockVault()
    return null
  }

  if (!sessionToken) return null
  if (!timingSafeEqual(hashToken(sessionToken), state.sessionTokenHash)) return null

  return left
}

function sealContext(table: SealedTable, rowId: string, keyVersion: number): string {
  if (typeof rowId !== 'string' || rowId.length === 0) {
    throw new Error('A row ID is required to seal or open a value')
  }
  return `${table}:${rowId}:${keyVersion}`
}

/**
 * Seals a JSON value for the `sealed` column of one row.
 *
 * The result can only be opened for the same table and row ID: copying it
 * to another row, or another table, makes it fail to open.
 *
 * Callers must have passed `requireUnlocked()` first; app code reaches this
 * through the handle that returns.
 *
 * @throws VaultLockedError when the vault is locked
 */
export async function seal(table: SealedTable, rowId: string, value: unknown): Promise<string> {
  const state = store[SLOT]
  if (!state) throw new VaultLockedError()
  const context = sealContext(table, rowId, state.keyVersion)

  const json = JSON.stringify(value)
  if (json === undefined) throw new Error('Only JSON values can be sealed')

  const { iv, ciphertext } = await encryptBytes(
    new TextEncoder().encode(json),
    state.dek,
    context
  )
  return `${SEALED_PREFIX}.${iv}.${ciphertext}`
}

/**
 * Opens a value produced by `seal` for the same table and row ID.
 *
 * @throws VaultLockedError when the vault is locked
 * @throws Error when the value is malformed, was tampered with, or belongs
 *   to a different row, table or key version
 */
export async function openSealed<T = unknown>(
  table: SealedTable,
  rowId: string,
  sealed: string
): Promise<T> {
  const state = store[SLOT]
  if (!state) throw new VaultLockedError()
  const context = sealContext(table, rowId, state.keyVersion)

  const parts = typeof sealed === 'string' ? sealed.split('.') : []
  if (parts.length !== 3 || parts[0] !== SEALED_PREFIX) {
    throw new Error('Not a sealed value')
  }

  let bytes: Uint8Array
  try {
    bytes = await decryptBytes({ iv: parts[1], ciphertext: parts[2] }, state.dek, context)
  } catch {
    // Keep the message free of any detail about the content.
    throw new Error(`Could not open the sealed value for ${table}`)
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T
}
