import { describe, expect, it } from 'vitest'
import { REF_PATTERN, generateRef } from '../ref'

describe('generateRef', () => {
  it('makes a short code such as RM-7F3K2Q', () => {
    expect('RM-7F3K2Q').toMatch(REF_PATTERN)
    for (let i = 0; i < 200; i += 1) expect(generateRef()).toMatch(REF_PATTERN)
  })

  it('avoids characters that are easily misread', () => {
    const all = Array.from({ length: 500 }, generateRef).join('').replaceAll('RM-', '')
    expect(all).not.toMatch(/[01OIL]/)
  })

  it('does not repeat itself in practice', () => {
    const codes = new Set(Array.from({ length: 100 }, generateRef))
    expect(codes.size).toBe(100)
  })
})
