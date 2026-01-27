import { describe, it, expect } from 'vitest'
import { encrypt, decrypt } from '../encryption'
import { deriveKey, generateSalt } from '../key-derivation'
import type { EncryptedData } from '../types'

describe('encryption', () => {
  async function createTestKey(): Promise<CryptoKey> {
    const salt = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
    return deriveKey('test-passphrase', salt)
  }

  describe('encrypt', () => {
    it('returns EncryptedData with ciphertext and iv as base64 strings', async () => {
      const key = await createTestKey()
      const plaintext = 'Hello, World!'
      const result = await encrypt(plaintext, key)
      expect(result).toHaveProperty('ciphertext')
      expect(result).toHaveProperty('iv')
      expect(typeof result.ciphertext).toBe('string')
      expect(typeof result.iv).toBe('string')
      expect(result.ciphertext).toMatch(/^[A-Za-z0-9+/]+=*$/)
      expect(result.iv).toMatch(/^[A-Za-z0-9+/]+=*$/)
    })

    it('produces different ciphertext for same plaintext (random IV)', async () => {
      const key = await createTestKey()
      const plaintext = 'Same text encrypted twice'
      const result1 = await encrypt(plaintext, key)
      const result2 = await encrypt(plaintext, key)
      expect(result1.ciphertext).not.toBe(result2.ciphertext)
      expect(result1.iv).not.toBe(result2.iv)
    })

    it('uses 12-byte IV (16 chars in base64)', async () => {
      const key = await createTestKey()
      const result = await encrypt('test', key)
      expect(result.iv.length).toBe(16)
    })
  })

  describe('decrypt', () => {
    it('decrypts ciphertext back to original plaintext', async () => {
      const key = await createTestKey()
      const originalText = 'Hello, World!'
      const encrypted = await encrypt(originalText, key)
      const decrypted = await decrypt(encrypted, key)
      expect(decrypted).toBe(originalText)
    })

    it('handles empty string', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('', key)
      const decrypted = await decrypt(encrypted, key)
      expect(decrypted).toBe('')
    })

    it('handles unicode characters', async () => {
      const key = await createTestKey()
      const unicodeText = 'Hello, World! Special chars!'
      const encrypted = await encrypt(unicodeText, key)
      const decrypted = await decrypt(encrypted, key)
      expect(decrypted).toBe(unicodeText)
    })

    it('handles long text', async () => {
      const key = await createTestKey()
      const longText = 'a'.repeat(10000)
      const encrypted = await encrypt(longText, key)
      const decrypted = await decrypt(encrypted, key)
      expect(decrypted).toBe(longText)
    })
  })

  describe('cross-key security', () => {
    it('throws error when decrypting with wrong key', async () => {
      const salt = generateSalt()
      const key1 = await deriveKey('passphrase-one', salt)
      const key2 = await deriveKey('passphrase-two', salt)
      const plaintext = 'Secret message'
      const encrypted = await encrypt(plaintext, key1)
      await expect(decrypt(encrypted, key2)).rejects.toThrow()
    })

    it('throws error when IV is tampered', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('Secret message', key)
      const tamperedEncrypted: EncryptedData = {
        ciphertext: encrypted.ciphertext,
        iv: 'AAAAAAAAAAAAAAAA',
      }
      await expect(decrypt(tamperedEncrypted, key)).rejects.toThrow()
    })

    it('throws error when ciphertext is tampered', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('Secret message', key)
      const tamperedCiphertext = 'A' + encrypted.ciphertext.slice(1)
      const tamperedEncrypted: EncryptedData = {
        ciphertext: tamperedCiphertext,
        iv: encrypted.iv,
      }
      await expect(decrypt(tamperedEncrypted, key)).rejects.toThrow()
    })
  })

  describe('round-trip encryption', () => {
    it('encrypt -> decrypt returns original for various inputs', async () => {
      const key = await createTestKey()
      const testCases = [
        'Simple text',
        'Text with numbers 12345',
        'Special chars !@#$%^&*()',
        'Unicode extended range test',
        'Multi\nline\ntext',
        JSON.stringify({ name: 'John', age: 30 }),
      ]
      for (const original of testCases) {
        const encrypted = await encrypt(original, key)
        const decrypted = await decrypt(encrypted, key)
        expect(decrypted).toBe(original)
      }
    })
  })
})
