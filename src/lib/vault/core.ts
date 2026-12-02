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
 *   the passphrase check; no other verifier is stored. Changing the
 *   passphrase, or making a new recovery key, replaces one wrapped copy and
 *   leaves the other and every row as they were.
 * - While unlocked, the DEK lives in server memory as a non-extractable
 *   `CryptoKey` on `globalThis`, next to a hash of the session token, the
 *   time of the last request from that session, and which of the two
 *   secrets opened it. None of that is ever written to disk.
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

/**
 * A value in a `sealed` column could not be opened with the vault's key:
 * it is damaged, was changed outside the app, or was copied from another
 * row. It says which table, and nothing about the content. A page can
 * catch it (`isSealedValueError`) to say that this one record cannot be
 * read, where the rest of the vault still can.
 */
export class SealedValueError extends Error {
  constructor(
    readonly table: SealedTable,
    message: string = `Could not open the sealed value for ${table}`
  ) {
    super(message)
    this.name = 'SealedValueError'
  }
}

/** Whether `error` is a `SealedValueError`, whichever copy of this module threw it. */
export function isSealedValueError(error: unknown): error is SealedValueError {
  return error instanceof Error && error.name === 'SealedValueError'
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

/** Which secret opened the session. Setting up a vault counts as the passphrase: it was just typed. */
export type UnlockMethod = 'passphrase' | 'recovery_key'

interface UnlockedState {
  dek: CryptoKey
  keyVersion: number
  /** How this session was unlocked. In memory only, gone with the lock. */
  unlockedWith: UnlockMethod
  /**
   * Whose profile this session works on: a profile's ID, or `null` for the
   * first profile created. In memory only, gone with the lock.
   */
  activeProfileId: string | null
  /** Changes with every change of person. Says nothing about who was chosen. */
  personMark: string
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

/** A fresh, random mark for the session's choice of person. */
function newPersonMark(): string {
  return randomBytes(16).toString('base64url')
}

/** Starts a session on an unlocked key, replacing any earlier session. */
function startSession(dek: CryptoKey, keyVersion: number, unlockedWith: UnlockMethod): string {
  const sessionToken = randomBytes(32).toString('base64url')
  clearTimeout(store[SLOT]?.idleTimer)
  const state: UnlockedState = {
    dek,
    keyVersion,
    unlockedWith,
    // Every unlock starts from the first profile created.
    activeProfileId: null,
    personMark: newPersonMark(),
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

    return { recoveryKey: recovery.text, sessionToken: startSession(dek, KEY_VERSION, 'passphrase') }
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

/**
 * The raw data key out of one of its wrapped copies, or `null` when the key
 * given does not open it. The caller overwrites the bytes once used.
 */
async function openWrapped(wrappedJson: string, kek: CryptoKey, context: string): Promise<Uint8Array | null> {
  const wrapped = parseWrapped(wrappedJson)
  if (!wrapped) return null
  try {
    return await decryptBytes(wrapped, kek, context)
  } catch {
    // Wrong passphrase or recovery key, or a damaged file.
    return null
  }
}

async function unwrapDek(
  wrappedJson: string,
  kek: CryptoKey,
  context: string
): Promise<CryptoKey | null> {
  const rawDek = await openWrapped(wrappedJson, kek, context)
  if (!rawDek) return null
  try {
    return await importAesKey(rawDek)
  } catch {
    return null
  } finally {
    rawDek.fill(0)
  }
}

function readKdfParams(meta: VaultMetaRow): KdfParams | null {
  try {
    return parseKdfParams(JSON.parse(meta.kdf_params))
  } catch {
    return null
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
    const params = readKdfParams(meta)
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
  return {
    sessionToken: startSession(dek, meta.key_version, 'passphrase' in secret ? 'passphrase' : 'recovery_key'),
  }
}

/**
 * How the session behind `sessionToken` was unlocked, or `null` when the
 * vault is not unlocked for that token. "Change passphrase" asks by it:
 * for the current passphrase, or, for someone who got in with the recovery
 * key, for the recovery key again.
 *
 * Kept in server memory with the key and nowhere else. Like
 * `sessionTimeLeftMs` it does not count as activity, and a caller without
 * the matching token learns nothing.
 */
export function sessionUnlockedWith(sessionToken: string | undefined): UnlockMethod | null {
  if (sessionTimeLeftMs(sessionToken) === null) return null
  return store[SLOT]?.unlockedWith ?? null
}

/** Whose profile a session works on, and the mark of that choice. */
export interface SessionPerson {
  /** The profile chosen, or `null` when none was: the first profile created is then used. */
  profileId: string | null
  /**
   * A random value that is made again with every change of person (and
   * every unlock). A page carries the mark it was rendered under, and
   * sends it back with every write. When the session's mark is another,
   * the page shows someone the session no longer works on: it must be read
   * again, and the server refuses what it sends
   * (`src/lib/profile/guard.ts`). It is not derived from the profile and
   * names nobody.
   */
  mark: string
}

/**
 * Whose profile the session behind `sessionToken` works on, or `null` when
 * the vault is not unlocked for that token.
 *
 * A household keeps several profiles in one vault and works on one at a
 * time. Which one is kept here, in server memory beside the key, and
 * nowhere else: not in the database, not in a cookie, not in a URL. Like
 * `sessionTimeLeftMs` it does not count as activity, and a caller without
 * the matching token learns nothing.
 */
export function sessionPerson(sessionToken: string | undefined): SessionPerson | null {
  if (sessionTimeLeftMs(sessionToken) === null) return null
  const state = store[SLOT]
  return state ? { profileId: state.activeProfileId, mark: state.personMark } : null
}

/**
 * Chooses whose profile the session works on from now (`null`: the first
 * profile created).
 *
 * A change of person gives the choice a new mark, so that every page
 * rendered for the person before is out of date. Choosing the profile the
 * session already works on changes nothing and keeps the mark: no page is
 * out of date, and other tabs keep what is typed in them. `null` always
 * gives a new mark, because who the first profile is may have changed (it
 * is chosen after a person is removed).
 *
 * Whether there is such a profile is the caller's to check; a choice that
 * names none falls back to the first profile (`src/lib/profile/guard.ts`).
 *
 * @returns false, and nothing is changed, when the vault is not unlocked for that token
 */
export function chooseSessionPerson(sessionToken: string | undefined, profileId: string | null): boolean {
  if (sessionTimeLeftMs(sessionToken) === null) return false
  const state = store[SLOT]
  if (!state) return false
  if (profileId !== null && state.activeProfileId === profileId) return true
  state.activeProfileId = profileId
  state.personMark = newPersonMark()
  return true
}

/**
 * Records who "the first profile created" turned out to be, for a session
 * that has chosen nobody, without a new mark: the pages rendered under
 * `mark` were rendered for that person, and the mark stands for them from
 * here on. A write that presents the mark after that person has been
 * removed then finds nobody, instead of whoever is first now.
 *
 * @returns true when the session is at `mark` and works on `profileId`
 *   (settled now or before). False, and nothing is changed, when the vault
 *   is not unlocked for that token, the mark is another, or the session
 *   works on someone else.
 */
export function settleSessionPerson(sessionToken: string | undefined, mark: string, profileId: string): boolean {
  if (sessionTimeLeftMs(sessionToken) === null) return false
  const state = store[SLOT]
  if (!state || state.personMark !== mark) return false
  if (state.activeProfileId === null) state.activeProfileId = profileId
  return state.activeProfileId === profileId
}

/** Why a passphrase change or a new recovery key did not happen. Nothing was changed. */
export type RekeyFailure =
  | 'no_vault'
  | 'wrong_passphrase'
  /** `vault_meta` was changed by someone else between the check and the write. */
  | 'changed_meanwhile'

interface OpenedWithPassphrase {
  /** The raw data key. Overwrite it once used. */
  rawDek: Uint8Array
  params: KdfParams
  salt: Uint8Array
}

/**
 * Opens the data key with the passphrase, by the same serialised key
 * derivation an unlock uses. `null` when the passphrase is wrong.
 */
async function openWithPassphrase(meta: VaultMetaRow, passphrase: string): Promise<OpenedWithPassphrase | null> {
  const params = readKdfParams(meta)
  if (!params) return null
  if (passphraseLength(passphrase, params.normalisation) > PASSPHRASE_MAX_LENGTH) return null

  const salt = new Uint8Array(Buffer.from(meta.salt, 'base64'))
  const kek = await derivePassphraseKek(passphrase, salt, params, params.normalisation)
  const rawDek = await openWrapped(meta.wrapped_dek, kek, wrapContext('wrapped_dek', meta.key_version))
  return rawDek ? { rawDek, params, salt } : null
}

/**
 * Opens the data key with the recovery key as typed. `null` when it is not
 * a recovery key or is not this vault's. The caller overwrites the bytes.
 */
async function openWithRecoveryKey(meta: VaultMetaRow, recoveryKey: string): Promise<Uint8Array | null> {
  const recoveryBytes = parseRecoveryKey(recoveryKey)
  if (!recoveryBytes) return null
  const salt = new Uint8Array(Buffer.from(meta.salt, 'base64'))
  try {
    // Opening the recovery key's copy is the check of the recovery key.
    return await openWrapped(
      meta.recovery_wrapped_dek,
      await deriveRecoveryKek(recoveryBytes, salt),
      wrapContext('recovery_wrapped_dek', meta.key_version)
    )
  } finally {
    recoveryBytes.fill(0)
  }
}

/**
 * Whether `secret` is the vault's passphrase (or its recovery key), for an
 * action that must be asked for again by someone who can open the vault:
 * being unlocked is not enough for it ("Remove this person").
 *
 * The check is the one an unlock makes: the secret must open its wrapped
 * copy of the data key, the passphrase by the same serialised key
 * derivation. The data key's bytes are overwritten at once. No session is
 * started, ended or changed, nothing is written, and the secret is neither
 * kept nor logged.
 */
export async function secretOpensVault(secret: { passphrase: string } | { recoveryKey: string }): Promise<boolean> {
  const meta = readMeta()
  if (!meta || meta.kdf !== KDF_NAME) return false

  const rawDek =
    'passphrase' in secret
      ? ((await openWithPassphrase(meta, secret.passphrase))?.rawDek ?? null)
      : await openWithRecoveryKey(meta, secret.recoveryKey)
  if (!rawDek) return false
  rawDek.fill(0)
  return true
}

/**
 * Proves that a freshly made wrap gives back the data key, before it
 * replaces the one that works.
 *
 * @throws when it does not
 */
async function assertOpens(wrappedJson: string, kek: CryptoKey, context: string, rawDek: Uint8Array): Promise<void> {
  const opened = await openWrapped(wrappedJson, kek, context)
  const same = opened !== null && opened.length === rawDek.length && timingSafeEqual(opened, rawDek)
  opened?.fill(0)
  if (!same) throw new Error('The new wrapped key does not open. Nothing was changed.')
}

/**
 * Replaces one wrapped copy of the data key, in one transaction.
 *
 * The write happens only while the row still holds both copies exactly as
 * they were read, and is rolled back unless the row then holds the new copy
 * beside the other one untouched. So the vault always has a passphrase wrap
 * and a recovery wrap that were each seen to open.
 *
 * @returns false when the row had changed since it was read (nothing written)
 */
function replaceWrap(
  meta: VaultMetaRow,
  column: 'wrapped_dek' | 'recovery_wrapped_dek',
  wrappedJson: string,
  inSameTransaction: (now: string) => void
): boolean {
  const db = getDb()
  const other = column === 'wrapped_dek' ? 'recovery_wrapped_dek' : 'wrapped_dek'
  return db.transaction(() => {
    const result = db.run(
      `UPDATE vault_meta SET ${column} = ?
        WHERE id = 1 AND wrapped_dek = ? AND recovery_wrapped_dek = ? AND salt = ? AND key_version = ?`,
      wrappedJson,
      meta.wrapped_dek,
      meta.recovery_wrapped_dek,
      meta.salt,
      meta.key_version
    )
    if (result.changes !== 1) return false

    inSameTransaction(new Date().toISOString())

    const stored = readMeta()
    if (
      !stored ||
      stored[column] !== wrappedJson ||
      stored[other] !== meta[other] ||
      stored.salt !== meta.salt ||
      stored.key_version !== meta.key_version
    ) {
      throw new Error('vault_meta does not hold what was written. Nothing was changed.')
    }
    return true
  })
}

/**
 * Changes the passphrase: the data key is wrapped again under a key derived
 * from the new passphrase. No row is re-encrypted, the recovery key's copy
 * is not touched, and whoever is unlocked stays unlocked.
 *
 * - The salt stays. This design has one salt for both wrapped copies, and
 *   the recovery key's copy cannot be made again without the recovery key.
 * - The new wrap is opened with a second, separate derivation from the new
 *   passphrase before it replaces the old one.
 * - The new passphrase is normalised by the rule the vault records (NFKC).
 *
 * @throws WeakPassphraseError when the new passphrase is too short, too long or only whitespace
 */
export async function changePassphrase(
  current: string,
  next: string
): Promise<{ ok: true } | { ok: false; reason: RekeyFailure | 'unchanged' }> {
  const problem = passphraseProblem(next)
  if (problem) throw new WeakPassphraseError(problem)

  const meta = readMeta()
  if (!meta || meta.kdf !== KDF_NAME) return { ok: false, reason: 'no_vault' }

  const opened = await openWithPassphrase(meta, current)
  if (!opened) return { ok: false, reason: 'wrong_passphrase' }
  const { rawDek, params, salt } = opened

  try {
    const form = params.normalisation
    if (normalisePassphrase(next, form) === normalisePassphrase(current, form)) {
      return { ok: false, reason: 'unchanged' }
    }

    const context = wrapContext('wrapped_dek', meta.key_version)
    const kek = await derivePassphraseKek(next, salt, params, form)
    const wrappedJson = JSON.stringify(await encryptBytes(rawDek, kek, context))
    await assertOpens(wrappedJson, await derivePassphraseKek(next, salt, params, form), context, rawDek)

    const done = replaceWrap(meta, 'wrapped_dek', wrappedJson, () => {
      // The same settings, with the normalisation rule written out (a vault
      // made before it was recorded has none).
      getDb().run('UPDATE vault_meta SET kdf_params = ? WHERE id = 1', JSON.stringify(params))
    })
    return done ? { ok: true } : { ok: false, reason: 'changed_meanwhile' }
  } finally {
    rawDek.fill(0)
  }
}

/**
 * Sets a new passphrase with the recovery key in place of the current
 * passphrase: for someone who has forgotten the passphrase. The recovery
 * key opens its own copy of the data key, and the data key is wrapped
 * again under a key derived from the new passphrase, which replaces the
 * passphrase's copy.
 *
 * The same care as `changePassphrase`: the new wrap is opened with a
 * second, separate derivation before anything is written, and one
 * transaction replaces `wrapped_dek` only while the row still holds both
 * copies as they were read, and rolls back unless the row then holds the
 * new copy beside the recovery key's copy untouched. There is no state in
 * which neither secret opens the vault. The recovery key keeps working,
 * and is not marked as unconfirmed: it was just typed.
 *
 * The recovery key is the proof here, whoever is unlocked: the caller must
 * pass what the person typed for this change, not something remembered
 * from the unlock. `changePassphrase` is unchanged and still needs the
 * current passphrase.
 *
 * @throws WeakPassphraseError when the new passphrase is too short, too long or only whitespace
 */
export async function changePassphraseWithRecoveryKey(
  recoveryKey: string,
  next: string
): Promise<{ ok: true } | { ok: false; reason: 'no_vault' | 'wrong_recovery_key' | 'changed_meanwhile' }> {
  const problem = passphraseProblem(next)
  if (problem) throw new WeakPassphraseError(problem)

  const meta = readMeta()
  if (!meta || meta.kdf !== KDF_NAME) return { ok: false, reason: 'no_vault' }
  const params = readKdfParams(meta)
  if (!params) return { ok: false, reason: 'no_vault' }

  const salt = new Uint8Array(Buffer.from(meta.salt, 'base64'))
  const rawDek = await openWithRecoveryKey(meta, recoveryKey)
  if (!rawDek) return { ok: false, reason: 'wrong_recovery_key' }

  try {
    const form = params.normalisation
    const context = wrapContext('wrapped_dek', meta.key_version)
    const kek = await derivePassphraseKek(next, salt, params, form)
    const wrappedJson = JSON.stringify(await encryptBytes(rawDek, kek, context))
    await assertOpens(wrappedJson, await derivePassphraseKek(next, salt, params, form), context, rawDek)

    const done = replaceWrap(meta, 'wrapped_dek', wrappedJson, () => {
      getDb().run('UPDATE vault_meta SET kdf_params = ? WHERE id = 1', JSON.stringify(params))
    })
    return done ? { ok: true } : { ok: false, reason: 'changed_meanwhile' }
  } finally {
    rawDek.fill(0)
  }
}

/**
 * Makes a new recovery key and replaces the recovery key's copy of the data
 * key with one wrapped under it. The old recovery key stops working; the
 * passphrase's copy is not touched.
 *
 * The vault records that the new key has not been confirmed as saved
 * (`recoveryKeyPending`) in the same transaction.
 *
 * @returns the new recovery key (show it once; it is not stored)
 */
export async function replaceRecoveryKey(
  passphrase: string
): Promise<{ ok: true; recoveryKey: string } | { ok: false; reason: RekeyFailure }> {
  const meta = readMeta()
  if (!meta || meta.kdf !== KDF_NAME) return { ok: false, reason: 'no_vault' }

  const opened = await openWithPassphrase(meta, passphrase)
  if (!opened) return { ok: false, reason: 'wrong_passphrase' }
  const { rawDek, salt } = opened
  const recovery = generateRecoveryKey()

  try {
    const context = wrapContext('recovery_wrapped_dek', meta.key_version)
    const kek = await deriveRecoveryKek(recovery.bytes, salt)
    const wrappedJson = JSON.stringify(await encryptBytes(rawDek, kek, context))

    // Checked from the text the person is about to be shown, read back the
    // way an unlock would read it.
    const typed = parseRecoveryKey(recovery.text)
    if (!typed) throw new Error('The new recovery key does not read back. Nothing was changed.')
    try {
      await assertOpens(wrappedJson, await deriveRecoveryKek(typed, salt), context, rawDek)
    } finally {
      typed.fill(0)
    }

    const done = replaceWrap(meta, 'recovery_wrapped_dek', wrappedJson, (now) => {
      getDb().run(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, '1', ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        RECOVERY_PENDING_KEY,
        now
      )
    })
    return done ? { ok: true, recoveryKey: recovery.text } : { ok: false, reason: 'changed_meanwhile' }
  } finally {
    rawDek.fill(0)
    recovery.bytes.fill(0)
  }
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
 * @throws SealedValueError when the value is malformed, was tampered with,
 *   or belongs to a different row, table or key version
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
    throw new SealedValueError(table, 'Not a sealed value')
  }

  let bytes: Uint8Array
  try {
    bytes = await decryptBytes({ iv: parts[1], ciphertext: parts[2] }, state.dek, context)
  } catch {
    // Keep the message free of any detail about the content.
    throw new SealedValueError(table)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T
  } catch {
    // Opened, and not what `seal` writes. The parser's own message could quote the content.
    throw new SealedValueError(table)
  }
}
