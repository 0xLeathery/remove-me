import { describe, expect, it } from 'vitest'
import { CHANNEL_CHOICES, KIND_ASKS, KIND_CHOICES, KIND_LABELS, withArticle } from '../labels'
import { OFFERED_KINDS } from '../prepare'

describe('KIND_ASKS', () => {
  it('has words for every kind the app prepares', () => {
    expect(Object.keys(KIND_ASKS).sort()).toEqual([...OFFERED_KINDS].sort())
  })
})

describe('the words for requests', () => {
  // Australian law gives no general right to have data removed.
  it('never call a request a deletion or an erasure', () => {
    const words = JSON.stringify([KIND_ASKS, KIND_CHOICES, KIND_LABELS, CHANNEL_CHOICES])
    expect(words).not.toMatch(/delet|eras|remov/i)
  })
})

describe('withArticle', () => {
  it('puts "a" or "an" before a thing, by its first sound', () => {
    expect(withArticle('first name')).toBe('a first name')
    expect(withArticle('phone number')).toBe('a phone number')
    expect(withArticle('address')).toBe('an address')
    expect(withArticle('email address')).toBe('an email address')
  })
})
