/**
 * Key import for AES-256-GCM using the Web Crypto API.
 */

/** AES-256 key length in bytes */
export const AES_KEY_BYTES = 32

/**
 * Imports 32 raw bytes as an AES-256-GCM key.
 *
 * The key is non-extractable: once imported, the raw bytes cannot be read
 * back out through the Web Crypto API. The caller still owns `raw` and
 * should overwrite it (`raw.fill(0)`) as soon as this resolves.
 *
 * @param raw - Exactly 32 bytes of key material
 * @returns A CryptoKey usable with `encrypt` / `decrypt`
 * @throws Error if `raw` is not 32 bytes
 */
export async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.byteLength !== AES_KEY_BYTES) {
    throw new Error('An AES-256 key must be exactly 32 bytes')
  }
  return crypto.subtle.importKey(
    'raw',
    raw as unknown as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}
