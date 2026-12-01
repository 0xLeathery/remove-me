import { describe, expect, it } from 'vitest'
import { checkRequest, readAllowedHosts } from '../request-guard'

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
    const { hosts: allowedHosts, unusable } = readAllowedHosts(' nas.home.arpa, Pi.Local ,,')
    expect(allowedHosts).toEqual([
      { name: 'nas.home.arpa', port: null },
      { name: 'pi.local', port: null },
    ])
    expect(unusable).toEqual([])
    expect(get('nas.home.arpa:3000', { allowedHosts }).allowed).toBe(true)
    expect(get('pi.local', { allowedHosts }).allowed).toBe(true)
    expect(get('other.home.arpa', { allowedHosts }).allowed).toBe(false)
    expect(readAllowedHosts(undefined)).toEqual({ hosts: [], unusable: [] })
  })

  it('accepts an entry written with a port, for that port only', () => {
    const { hosts: allowedHosts, unusable } = readAllowedHosts('nas.home.arpa:8443, [fd00::1]:3000')
    expect(unusable).toEqual([])
    expect(get('nas.home.arpa:8443', { allowedHosts }).allowed).toBe(true)
    expect(get('NAS.home.arpa:8443', { allowedHosts }).allowed).toBe(true)
    expect(get('nas.home.arpa:3000', { allowedHosts }).allowed).toBe(false)
    expect(get('[fd00::1]:3000', { allowedHosts }).allowed).toBe(true)
    expect(get('[fd00::1]:3001', { allowedHosts }).allowed).toBe(false)
  })

  it('compares an entry with a port against the default port when Host has none', () => {
    const { hosts: allowedHosts } = readAllowedHosts('nas.home.arpa:443, pi.local:80')
    expect(get('nas.home.arpa', { allowedHosts, scheme: 'https' }).allowed).toBe(true)
    expect(get('nas.home.arpa', { allowedHosts, scheme: 'http' }).allowed).toBe(false)
    expect(get('pi.local', { allowedHosts, scheme: 'http' }).allowed).toBe(true)
  })

  it('reports the entries that can never match a Host header', () => {
    const { hosts, unusable } = readAllowedHosts(
      'http://nas.home.arpa, nas.home.arpa/, *.home.arpa, two words, nas.home.arpa:99999, pi.local:0, fine.home.arpa'
    )
    expect(hosts).toEqual([{ name: 'fine.home.arpa', port: null }])
    expect(unusable).toEqual([
      'http://nas.home.arpa',
      'nas.home.arpa/',
      '*.home.arpa',
      'two words',
      'nas.home.arpa:99999',
      'pi.local:0',
    ])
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

  it('compares the scheme of the Origin as well as its host and port', () => {
    const on = (scheme: 'http' | 'https', origin: string, host: string) =>
      checkRequest({ method: 'POST', host, origin, scheme, allowedHosts: [{ name: 'nas.home.arpa', port: null }] })

    // Host has no port: the Origin's own default port used to make these pass.
    expect(on('http', 'https://localhost', 'localhost').allowed).toBe(false)
    expect(on('https', 'http://nas.home.arpa', 'nas.home.arpa').allowed).toBe(false)
    expect(on('http', 'https://localhost:3000', 'localhost:3000').allowed).toBe(false)

    expect(on('http', 'http://localhost', 'localhost').allowed).toBe(true)
    expect(on('http', 'http://localhost:80', 'localhost').allowed).toBe(true)
    expect(on('https', 'https://nas.home.arpa', 'nas.home.arpa').allowed).toBe(true)
    expect(on('https', 'https://nas.home.arpa', 'nas.home.arpa:443').allowed).toBe(true)
    expect(on('https', 'https://nas.home.arpa:8443', 'nas.home.arpa:8443').allowed).toBe(true)
  })

  it('treats the scheme as http when it is not given', () => {
    expect(post('https://localhost:3000').allowed).toBe(false)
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

describe('Sec-Fetch-Site check', () => {
  const send = (method: string, fetchSite: string | null, origin: string | null = null) =>
    checkRequest({ method, host: 'localhost:3000', origin, fetchSite, allowedHosts: [] })

  it('rejects a state-changing request the browser marks as cross-site, even with no Origin', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      expect(send(method, 'cross-site').allowed, method).toBe(false)
    }
    expect(send('POST', 'Cross-Site').allowed).toBe(false)
    // An Origin that matches does not rescue it.
    expect(send('POST', 'cross-site', 'http://localhost:3000').allowed).toBe(false)
  })

  it('lets a cross-site GET or HEAD through: following a link to the app is not an attack', () => {
    expect(send('GET', 'cross-site').allowed).toBe(true)
    expect(send('HEAD', 'cross-site').allowed).toBe(true)
  })

  it('allows same-origin requests, and requests from clients that do not send the header', () => {
    expect(send('POST', 'same-origin', 'http://localhost:3000').allowed).toBe(true)
    expect(send('POST', 'none').allowed).toBe(true)
    expect(send('POST', null).allowed).toBe(true)
  })

  it('still applies the Origin check to a same-site request from another port', () => {
    expect(send('POST', 'same-site', 'http://localhost:4000').allowed).toBe(false)
  })

  it('accepts a hidden Origin only when the browser itself says the request is same-origin', () => {
    // A form posted by the browser from one of our own pages: the
    // `Referrer-Policy: no-referrer` header makes the browser send `Origin: null`.
    expect(send('POST', 'same-origin', 'null')).toEqual({
      allowed: true,
      restoredOrigin: 'http://localhost:3000',
    })
    expect(
      checkRequest({
        method: 'POST',
        host: 'NAS.home.arpa',
        origin: 'null',
        fetchSite: 'same-origin',
        scheme: 'https',
        allowedHosts: [{ name: 'nas.home.arpa', port: null }],
      })
    ).toEqual({ allowed: true, restoredOrigin: 'https://nas.home.arpa' })

    expect(send('POST', null, 'null').allowed).toBe(false)
    expect(send('POST', 'same-site', 'null').allowed).toBe(false)
    expect(send('POST', 'cross-site', 'null').allowed).toBe(false)
    expect(send('POST', 'none', 'null').allowed).toBe(false)
  })
})
