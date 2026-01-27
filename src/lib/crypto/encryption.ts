/**
 * AES-256-GCM encryption module using Web Crypto API.
 * Provides symmetric encryption/decryption for personal data.
 */

import type { EncryptedData } from './types'

/** IV length in bytes for AES-GCM (96-bit IV is recommended) */
const IV_LENGTH = 12

/**
 * Converts a Uint8Array to a base64 string.
 * Works in both Node.js and browser environments.
 */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  // Use Buffer in Node.js environment
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64')
  }
  // Fallback for browser
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

/**
 * Converts a base64 string to a Uint8Array.
 * Works in both Node.js and browser environments.
 */
function base64ToUint8Array(base64: string): Uint8Array {
  // Use Buffer in Node.js environment
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'))
  }
  // Fallback for browser
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

/**
 * Encrypts plaintext using AES-256-GCM with a random IV.
 * Each encryption produces different ciphertext due to random IV.
 *
 * @param plaintext - The text to encrypt
 * @param key - AES-256-GCM CryptoKey (from deriveKey)
 * @returns EncryptedData with base64-encoded ciphertext and IV
 */
export async function encrypt(plaintext: string, key: CryptoKey): Promise<EncryptedData> {
  const encoder = new TextEncoder()

  // Generate a random 12-byte IV (never reuse!)
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))

  // Encrypt the plaintext
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(plaintext)
  )

  // Convert to base64 for JSON storage
  return {
    ciphertext: uint8ArrayToBase64(new Uint8Array(ciphertextBuffer)),
    iv: uint8ArrayToBase64(iv),
  }
}

/**
 * Decrypts ciphertext using AES-256-GCM.
 * Throws an error if decryption fails (wrong key, tampered data, etc.)
 *
 * @param encrypted - EncryptedData with base64-encoded ciphertext and IV
 * @param key - AES-256-GCM CryptoKey (same key used for encryption)
 * @returns The original plaintext
 * @throws Error if decryption fails
 */
export async function decrypt(encrypted: EncryptedData, key: CryptoKey): Promise<string> {
  const decoder = new TextDecoder()

  // Decode from base64
  const ciphertext = base64ToUint8Array(encrypted.ciphertext)
  const iv = base64ToUint8Array(encrypted.iv)

  // Decrypt the ciphertext
  // Cast to BufferSource to satisfy TypeScript strict mode with Web Crypto types
  const plaintextBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  )

  return decoder.decode(plaintextBuffer)
}
