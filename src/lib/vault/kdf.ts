/**
 * Key derivation for the vault.
 *
 * - Passphrase → scrypt → 32-byte key-encryption key (KEK).
 * - Recovery key (already 160 random bits) → HKDF-SHA256 → KEK. A slow KDF
 *   adds nothing to a key that cannot be guessed.
 *
 * Both return non-extractable AES-256-GCM keys; the intermediate bytes are
 * overwritten before returning.
 */
import { hkdf, scrypt } from 'node:crypto'
import { importAesKey } from '@/lib/crypto/keys'

export interface ScryptParams {
  /** CPU/memory cost. A power of two. */
  N: number
  /** Block size. */
  r: number
  /** Parallelisation. */
  p: number
}

export const KDF_NAME = 'scrypt'

/** N = 2^17, r = 8, p = 1: about 128 MB and a few hundred milliseconds. */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { N: 2 ** 17, r: 8, p: 1 }

export const SALT_BYTES = 16

const KEY_BYTES = 32
const RECOVERY_INFO = 'remove-me/recovery-kek/v1'

// Bounds for parameters read back from the database file. Too low would be
// a weak vault; too high would let a damaged file exhaust memory.
const MIN_N = 2 ** 14
const MAX_N = 2 ** 20
const MAX_R = 16
const MAX_P = 4

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 1 && (n & (n - 1)) === 0
}

/** Checks scrypt parameters and returns a clean copy, or `null` if unusable. */
export function validateScryptParams(value: unknown): ScryptParams | null {
  if (typeof value !== 'object' || value === null) return null
  const { N, r, p } = value as Record<string, unknown>
  if (typeof N !== 'number' || !isPowerOfTwo(N) || N < MIN_N || N > MAX_N) return null
  if (typeof r !== 'number' || !Number.isInteger(r) || r < 8 || r > MAX_R) return null
  if (typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > MAX_P) return null
  return { N, r, p }
}

/**
 * Whether scrypt settings ask for more than this build's own
 * (`DEFAULT_SCRYPT_PARAMS`): more memory (128 × N × r bytes) or more work
 * (N × r × p) for each derivation. A vault this build makes never does.
 * A restored file may not: its key record is the one part of a backup that
 * says how much every unlock attempt costs, and within the bounds above
 * that could be about 2 GB and many times the time.
 */
export function costsMoreThanOwn(params: ScryptParams): boolean {
  const own = DEFAULT_SCRYPT_PARAMS
  return params.N * params.r > own.N * own.r || params.N * params.r * params.p > own.N * own.r * own.p
}

/** The Unicode normalisation forms a vault may name. */
export type NormalisationForm = 'NFKC'

/** What new vaults use, and what a vault that names none is taken to use. */
export const DEFAULT_NORMALISATION: NormalisationForm = 'NFKC'

/** Everything `vault_meta.kdf_params` holds. */
export interface KdfParams extends ScryptParams {
  /** How the passphrase is normalised before it is measured and derived. */
  normalisation: NormalisationForm
}

/**
 * Reads `vault_meta.kdf_params`. A vault made before the normalisation was
 * recorded has none and is treated as NFKC, which is what it used.
 *
 * @returns `null` when the scrypt settings are unusable or the vault names
 *   a normalisation this version does not know (deriving with another form
 *   could never unlock it)
 */
export function parseKdfParams(value: unknown): KdfParams | null {
  const scryptParams = validateScryptParams(value)
  if (!scryptParams) return null
  const form = (value as Record<string, unknown>).normalisation
  if (form !== undefined && form !== DEFAULT_NORMALISATION) return null
  return { ...scryptParams, normalisation: DEFAULT_NORMALISATION }
}

/**
 * Unicode has several byte sequences for the same visible text. Normalising
 * means a passphrase typed on another keyboard or system still matches.
 */
export function normalisePassphrase(
  passphrase: string,
  form: NormalisationForm = DEFAULT_NORMALISATION
): string {
  return passphrase.normalize(form)
}

// scrypt at these settings needs about 128 MB per run. Running derivations
// one at a time stops a burst of unlock attempts from multiplying that.
let queue: Promise<unknown> = Promise.resolve()

function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task)
  queue = run.catch(() => undefined)
  return run
}

function scryptBytes(
  passphrase: string,
  salt: Uint8Array,
  params: ScryptParams,
  form: NormalisationForm
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      Buffer.from(normalisePassphrase(passphrase, form), 'utf8'),
      salt,
      KEY_BYTES,
      // Node's default memory cap (32 MB) is below what N = 2^17 needs
      // (128 * N * r bytes); allow twice the requirement.
      { N: params.N, r: params.r, p: params.p, maxmem: 256 * params.N * params.r },
      (error, key) => (error ? reject(error) : resolve(key))
    )
  })
}

/** Derives the key-encryption key from the passphrase. */
export function derivePassphraseKek(
  passphrase: string,
  salt: Uint8Array,
  params: ScryptParams,
  form: NormalisationForm = DEFAULT_NORMALISATION
): Promise<CryptoKey> {
  return inTurn(async () => {
    const raw = await scryptBytes(passphrase, salt, params, form)
    try {
      return await importAesKey(raw)
    } finally {
      raw.fill(0)
    }
  })
}

/** Derives the key-encryption key from the recovery key's bytes. */
export async function deriveRecoveryKek(
  recoveryKey: Uint8Array,
  salt: Uint8Array
): Promise<CryptoKey> {
  const raw = await new Promise<Uint8Array>((resolve, reject) => {
    hkdf('sha256', recoveryKey, salt, RECOVERY_INFO, KEY_BYTES, (error, key) =>
      error ? reject(error) : resolve(new Uint8Array(key))
    )
  })
  try {
    return await importAesKey(raw)
  } finally {
    raw.fill(0)
  }
}
