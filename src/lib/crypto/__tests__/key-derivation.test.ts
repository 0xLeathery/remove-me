import { describe, it, expect } from 'vitest'
import { deriveKey, generateSalt } from '../key-derivation'

describe('key-derivation', () => {
  describe('generateSalt', () => {
    it('generates a 16-byte Uint8Array', () => {
      const salt = generateSalt()
      expect(salt).toBeInstanceOf(Uint8Array)
      expect(salt.length).toBe(16)
    })

    it('generates different values each time (random)', () => {
      const salt1 = generateSalt()
      const salt2 = generateSalt()
      const hex1 = Buffer.from(salt1).toString('hex')
      const hex2 = Buffer.from(salt2).toString('hex')
      expect(hex1).not.toBe(hex2)
    })
  })

  describe('deriveKey', () => {
    it('derives a CryptoKey from passphrase and salt', async () => {
      const passphrase = 'test-passphrase'
      const salt = generateSalt()
      const key = await deriveKey(passphrase, salt)
      expect(key).toBeDefined()
      expect(key.type).toBe('secret')
      expect(key.algorithm.name).toBe('AES-GCM')
    })

    it('produces the same key for same passphrase and salt (deterministic)', async () => {
      const passphrase = 'deterministic-test'
      const salt = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
      const key1 = await deriveKey(passphrase, salt)
      const key2 = await deriveKey(passphrase, salt)
      const raw1 = await crypto.subtle.exportKey('raw', key1)
      const raw2 = await crypto.subtle.exportKey('raw', key2)
      const hex1 = Buffer.from(raw1).toString('hex')
      const hex2 = Buffer.from(raw2).toString('hex')
      expect(hex1).toBe(hex2)
    })

    it('produces different keys for different passphrases', async () => {
      const salt = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
      const key1 = await deriveKey('passphrase-one', salt)
      const key2 = await deriveKey('passphrase-two', salt)
      const raw1 = await crypto.subtle.exportKey('raw', key1)
      const raw2 = await crypto.subtle.exportKey('raw', key2)
      const hex1 = Buffer.from(raw1).toString('hex')
      const hex2 = Buffer.from(raw2).toString('hex')
      expect(hex1).not.toBe(hex2)
    })

    it('produces different keys for different salts', async () => {
      const passphrase = 'same-passphrase'
      const salt1 = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
      const salt2 = new Uint8Array([16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
      const key1 = await deriveKey(passphrase, salt1)
      const key2 = await deriveKey(passphrase, salt2)
      const raw1 = await crypto.subtle.exportKey('raw', key1)
      const raw2 = await crypto.subtle.exportKey('raw', key2)
      const hex1 = Buffer.from(raw1).toString('hex')
      const hex2 = Buffer.from(raw2).toString('hex')
      expect(hex1).not.toBe(hex2)
    })

    it('uses AES-256 (256-bit key length)', async () => {
      const passphrase = 'test'
      const salt = generateSalt()
      const key = await deriveKey(passphrase, salt)
      const algorithm = key.algorithm as AesKeyAlgorithm
      expect(algorithm.length).toBe(256)
    })
  })
})
