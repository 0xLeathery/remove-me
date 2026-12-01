import { describe, it, expect } from 'vitest'
import { importAesKey } from '../keys'

describe('importAesKey', () => {
  it('imports 32 bytes as an AES-256-GCM key', async () => {
    const key = await importAesKey(new Uint8Array(32).fill(9))
    expect(key.type).toBe('secret')
    expect(key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 })
    expect([...key.usages].sort()).toEqual(['decrypt', 'encrypt'])
  })

  it('makes the key non-extractable', async () => {
    const key = await importAesKey(new Uint8Array(32).fill(9))
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
  })

  it('rejects key material that is not 32 bytes', async () => {
    await expect(importAesKey(new Uint8Array(16))).rejects.toThrow(/32 bytes/)
    await expect(importAesKey(new Uint8Array(33))).rejects.toThrow(/32 bytes/)
  })
})
