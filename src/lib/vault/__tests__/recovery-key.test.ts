import { describe, expect, it } from 'vitest'
import {
  RECOVERY_KEY_BYTES,
  formatRecoveryKey,
  generateRecoveryKey,
  parseRecoveryKey,
} from '../recovery-key'

describe('recovery key', () => {
  it('carries at least 160 bits of randomness', () => {
    expect(RECOVERY_KEY_BYTES * 8).toBeGreaterThanOrEqual(160)
    expect(generateRecoveryKey().bytes.byteLength).toBe(RECOVERY_KEY_BYTES)
  })

  it('is shown as base32 in groups of four', () => {
    const { text } = generateRecoveryKey()
    expect(text).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){7}$/)
  })

  it('differs every time', () => {
    expect(generateRecoveryKey().text).not.toBe(generateRecoveryKey().text)
  })

  it('encodes known bytes as RFC 4648 base32', () => {
    // "12345678901234567890" in ASCII, the RFC 6238 test secret
    const bytes = new TextEncoder().encode('12345678901234567890')
    expect(formatRecoveryKey(bytes)).toBe('GEZD-GNBV-GY3T-QOJQ-GEZD-GNBV-GY3T-QOJQ')
  })

  it('parses back to the same bytes', () => {
    const { bytes, text } = generateRecoveryKey()
    expect(Array.from(parseRecoveryKey(text) ?? [])).toEqual(Array.from(bytes))
  })

  it('accepts lower case, spaces and missing hyphens', () => {
    const { bytes, text } = generateRecoveryKey()
    const sloppy = `  ${text.toLowerCase().replaceAll('-', ' ')} `
    expect(Array.from(parseRecoveryKey(sloppy) ?? [])).toEqual(Array.from(bytes))
    expect(Array.from(parseRecoveryKey(text.replaceAll('-', '')) ?? [])).toEqual(Array.from(bytes))
  })

  it('rejects the wrong length and characters outside the alphabet', () => {
    const { text } = generateRecoveryKey()
    expect(parseRecoveryKey('')).toBeNull()
    expect(parseRecoveryKey(text.slice(0, -1))).toBeNull()
    expect(parseRecoveryKey(text + 'A')).toBeNull()
    expect(parseRecoveryKey('1' + text.slice(1))).toBeNull()
    expect(parseRecoveryKey('correct horse battery staple')).toBeNull()
  })
})
