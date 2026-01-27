/**
 * Key derivation module using PBKDF2 with Web Crypto API.
 * Derives AES-256 encryption keys from user passphrases.
 */

/** PBKDF2 iteration count per OWASP 2023 recommendation for SHA-256 */
const PBKDF2_ITERATIONS = 600_000

/** Salt length in bytes */
const SALT_LENGTH = 16

/**
 * Generates a cryptographically secure random salt.
 * @returns A 16-byte Uint8Array suitable for PBKDF2 key derivation
 */
export function generateSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(SALT_LENGTH))
}

/**
 * Derives an AES-256-GCM encryption key from a passphrase using PBKDF2.
 * Uses 600,000 iterations per OWASP 2023 recommendations.
 *
 * @param passphrase - The user's passphrase
 * @param salt - A 16-byte random salt (use generateSalt())
 * @returns A CryptoKey suitable for AES-256-GCM encryption/decryption
 */
export async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder()

  // Import passphrase as raw key material for PBKDF2
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  )

  // Derive the AES-256-GCM key
  // Cast salt to BufferSource to satisfy TypeScript strict mode with Web Crypto types
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true, // extractable for testing (comparing keys)
    ['encrypt', 'decrypt']
  )
}
