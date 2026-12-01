import { describe, expect, it } from 'vitest'
import { checkRequest, parseAllowedHosts } from '../request-guard'

const get = (host: string | null, extra: Partial<Parameters<typeof checkRequest>[0]> = {}) =>
  checkRequest({ method: 'GET', host, origin: null, allowedHosts: [], ...extra })

describe('Host check', () => {
  it('allows localhost, 127.0.0.1 and [::1] on any port', () => {
    for (const host of [
      'localhost',
      'localhost:3000',
      'LOCALHOST:3917',
      '127.0.0.1',
      '127.0.0.1:3000',
      '[::1]',
      '[::1]:3000',
    ]) {
      expect(get(host), host).toEqual({ allowed: true })
    }
  })

  it('rejects any other host', () => {
    for (const host of [
      'evil.example',
      'evil.example:3000',
      'localhost.evil.example',
      'evil-localhost',
      '127.0.0.1.evil.example',
      '127.0.0.2',
      '192.168.1.10:3000',
      '0.0.0.0:3000',
      '[::2]:3000',
      'localhost:3000@evil.example',
      'localhost:abc',
      'localhost:',
      '',
    ]) {
      expect(get(host).allowed, host).toBe(false)
    }
  })

  it('rejects a request with no Host header', () => {
    expect(get(null).allowed).toBe(false)
  })

  it('allows hosts listed in REMOVE_ME_ALLOWED_HOSTS, on any port', () => {
    const allowedHosts = parseAllowedHosts(' nas.home.arpa, Pi.Local ,,')
    expect(allowedHosts).toEqual(['nas.home.arpa', 'pi.local'])
    expect(get('nas.home.arpa:3000', { allowedHosts }).allowed).toBe(true)
    expect(get('pi.local', { allowedHosts }).allowed).toBe(true)
    expect(get('other.home.arpa', { allowedHosts }).allowed).toBe(false)
    expect(parseAllowedHosts(undefined)).toEqual([])
  })
})

describe('Origin check', () => {
  const post = (origin: string | null, host = 'localhost:3000') =>
    checkRequest({ method: 'POST', host, origin, allowedHosts: [] })

  it('allows a state-changing request whose Origin matches Host', () => {
    expect(post('http://localhost:3000').allowed).toBe(true)
    expect(post('http://127.0.0.1:3917', '127.0.0.1:3917').allowed).toBe(true)
    expect(post('http://[::1]:3000', '[::1]:3000').allowed).toBe(true)
  })

  it('allows a state-changing request with no Origin header', () => {
    expect(post(null).allowed).toBe(true)
  })

  it('rejects a foreign Origin', () => {
    expect(post('https://evil.example').allowed).toBe(false)
    expect(post('http://evil.example:3000').allowed).toBe(false)
  })

  it('rejects the same name on another port, and another loopback name', () => {
    expect(post('http://localhost:4000').allowed).toBe(false)
    expect(post('http://127.0.0.1:3000').allowed).toBe(false)
  })

  it('rejects an opaque or malformed Origin', () => {
    expect(post('null').allowed).toBe(false)
    expect(post('not a url').allowed).toBe(false)
    expect(post('').allowed).toBe(false)
  })

  it('applies to every method except GET and HEAD', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'post']) {
      expect(
        checkRequest({ method, host: 'localhost:3000', origin: 'https://evil.example', allowedHosts: [] })
          .allowed,
        method
      ).toBe(false)
    }
    for (const method of ['GET', 'HEAD']) {
      expect(
        checkRequest({ method, host: 'localhost:3000', origin: 'https://evil.example', allowedHosts: [] })
          .allowed,
        method
      ).toBe(true)
    }
  })

  it('still rejects a bad Host when the Origin matches it', () => {
    expect(post('http://evil.example', 'evil.example').allowed).toBe(false)
  })
})
