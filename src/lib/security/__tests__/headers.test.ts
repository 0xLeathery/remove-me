import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy, newNonce, securityHeaders } from '../headers'

function directive(policy: string, name: string): string[] {
  const found = policy
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .find((words) => words[0] === name)
  if (!found) throw new Error(`No ${name} directive in: ${policy}`)
  return found.slice(1)
}

describe('contentSecurityPolicy', () => {
  const policy = contentSecurityPolicy('abc123', { development: false })

  it('forbids framing by any site', () => {
    expect(directive(policy, 'frame-ancestors')).toEqual(["'none'"])
  })

  it('runs only scripts that carry this response\'s nonce, or that those scripts load', () => {
    expect(directive(policy, 'script-src')).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"])
    expect(policy).not.toContain('unsafe-eval')
  })

  it('keeps everything else on this origin', () => {
    expect(directive(policy, 'default-src')).toEqual(["'self'"])
    expect(directive(policy, 'connect-src')).toEqual(["'self'"])
    expect(directive(policy, 'form-action')).toEqual(["'self'"])
    expect(directive(policy, 'base-uri')).toEqual(["'self'"])
    expect(directive(policy, 'object-src')).toEqual(["'none'"])
  })

  it('does not ask the browser to upgrade requests: the app is served over plain http on localhost', () => {
    expect(policy).not.toContain('upgrade-insecure-requests')
  })

  it('allows eval only in development, where React needs it', () => {
    expect(directive(contentSecurityPolicy('abc123', { development: true }), 'script-src')).toContain(
      "'unsafe-eval'"
    )
  })

  it('is a single header line', () => {
    expect(policy).not.toMatch(/[\r\n]/)
  })
})

describe('securityHeaders', () => {
  it('sets the policy, nosniff and no-referrer', () => {
    expect(securityHeaders('the policy')).toEqual({
      'Content-Security-Policy': 'the policy',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
  })
})

describe('newNonce', () => {
  it('is 128 random bits in base64, different every time', () => {
    const seen = new Set(Array.from({ length: 50 }, () => newNonce()))
    expect(seen.size).toBe(50)
    for (const nonce of seen) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/)
  })
})
