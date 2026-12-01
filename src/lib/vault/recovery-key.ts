/**
 * The recovery key: 160 random bits, shown to the user once at setup as
 * base32 (RFC 4648 alphabet, no padding) in groups of four, for example
 * `GEZD-GNBV-GY3T-QOJQ-GEZD-GNBV-GY3T-QOJQ`. It unlocks the vault when the
 * passphrase is lost. It is never stored.
 */
import { randomBytes } from 'node:crypto'

/** 20 bytes = 160 bits = exactly 32 base32 characters. */
export const RECOVERY_KEY_BYTES = 20

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const ENCODED_LENGTH = (RECOVERY_KEY_BYTES * 8) / 5
const GROUP = 4

function base32Encode(bytes: Uint8Array): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(buffer >>> (bits - 5)) & 31]
      bits -= 5
    }
    buffer &= (1 << bits) - 1
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31]
  return out
}

function base32Decode(text: string): Uint8Array | null {
  const out = new Uint8Array(Math.floor((text.length * 5) / 8))
  let buffer = 0
  let bits = 0
  let index = 0
  for (const char of text) {
    const value = ALPHABET.indexOf(char)
    if (value === -1) return null
    buffer = (buffer << 5) | value
    bits += 5
    if (bits >= 8) {
      out[index++] = (buffer >>> (bits - 8)) & 255
      bits -= 8
    }
    buffer &= (1 << bits) - 1
  }
  return out
}

/** Formats recovery-key bytes for display. */
export function formatRecoveryKey(bytes: Uint8Array): string {
  const encoded = base32Encode(bytes)
  const groups: string[] = []
  for (let i = 0; i < encoded.length; i += GROUP) groups.push(encoded.slice(i, i + GROUP))
  return groups.join('-')
}

/** Makes a new random recovery key. Overwrite `bytes` once it has been used. */
export function generateRecoveryKey(): { bytes: Uint8Array; text: string } {
  const bytes = new Uint8Array(randomBytes(RECOVERY_KEY_BYTES))
  return { bytes, text: formatRecoveryKey(bytes) }
}

/**
 * Reads a recovery key as typed by a person: case, spaces and hyphens are
 * ignored. Returns `null` when it is not a well-formed recovery key.
 */
export function parseRecoveryKey(text: string): Uint8Array | null {
  const cleaned = text.replace(/[\s-]/g, '').toUpperCase()
  if (cleaned.length !== ENCODED_LENGTH) return null
  return base32Decode(cleaned)
}
