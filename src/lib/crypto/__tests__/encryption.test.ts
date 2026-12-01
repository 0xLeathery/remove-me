import { describe, it, expect } from 'vitest'
import { encrypt, decrypt, encryptBytes, decryptBytes } from '../encryption'
import { importAesKey } from '../keys'
import type { EncryptedData } from '../types'

describe('encryption', () => {
  async function createTestKey(): Promise<CryptoKey> {
    return importAesKey(new Uint8Array(32).fill(7))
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
      const key1 = await importAesKey(new Uint8Array(32).fill(1))
      const key2 = await importAesKey(new Uint8Array(32).fill(2))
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
      // Swap the first character for a different one: writing a fixed 'A'
      // changes nothing when the ciphertext already starts with it.
      const first = encrypted.ciphertext[0] === 'A' ? 'B' : 'A'
      const tamperedCiphertext = first + encrypted.ciphertext.slice(1)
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

  describe('additional authenticated data', () => {
    it('round-trips when the same additional data is given', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('Secret message', key, 'profiles:p1:1')
      await expect(decrypt(encrypted, key, 'profiles:p1:1')).resolves.toBe('Secret message')
    })

    it('fails when the additional data differs', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('Secret message', key, 'profiles:p1:1')
      await expect(decrypt(encrypted, key, 'profiles:p2:1')).rejects.toThrow()
    })

    it('fails when the additional data is left out on decrypt', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('Secret message', key, 'profiles:p1:1')
      await expect(decrypt(encrypted, key)).rejects.toThrow()
    })

    it('fails when additional data is given for data sealed without it', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('Secret message', key)
      await expect(decrypt(encrypted, key, 'profiles:p1:1')).rejects.toThrow()
    })
  })

  describe('byte-level functions', () => {
    it('round-trips raw bytes with additional data', async () => {
      const key = await createTestKey()
      const bytes = new Uint8Array([0, 1, 2, 253, 254, 255])
      const encrypted = await encryptBytes(bytes, key, 'vault_meta:wrapped_dek:1')
      const decrypted = await decryptBytes(encrypted, key, 'vault_meta:wrapped_dek:1')
      expect(Array.from(decrypted)).toEqual(Array.from(bytes))
    })

    it('rejects an IV that is not 12 bytes', async () => {
      const key = await createTestKey()
      const encrypted = await encrypt('Secret message', key)
      await expect(decrypt({ ...encrypted, iv: 'AAAA' }, key)).rejects.toThrow()
    })
  })
})
