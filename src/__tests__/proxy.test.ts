import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it } from 'vitest'
import { proxy } from '../proxy'

const savedHosts = process.env.REMOVE_ME_ALLOWED_HOSTS

afterEach(() => {
  if (savedHosts === undefined) delete process.env.REMOVE_ME_ALLOWED_HOSTS
  else process.env.REMOVE_ME_ALLOWED_HOSTS = savedHosts
})

function send(url: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  const host = new URL(url).host
  return proxy(new NextRequest(url, { method: init.method ?? 'GET', headers: { host, ...init.headers } }))
}

/** The request headers the proxy passes on in place of the browser's (Next.js encodes them on the response). */
function forwardedHeader(response: Response, name: string): string | null {
  return response.headers.get(`x-middleware-request-${name}`)
}

describe('proxy: request guard', () => {
  it('lets a loopback request through', () => {
    expect(send('http://127.0.0.1:3917/setup').status).toBe(200)
  })

  it('answers 403 to a foreign Host', () => {
    const response = send('http://127.0.0.1:3917/setup', { headers: { host: 'evil.example' } })
    expect(response.status).toBe(403)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('answers 403 to a POST with a foreign Origin', () => {
    const response = send('http://127.0.0.1:3917/unlock', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    })
    expect(response.status).toBe(403)
  })

  it('answers 403 to a POST the browser marks as cross-site, with or without an Origin', () => {
    expect(
      send('http://127.0.0.1:3917/unlock', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }).status
    ).toBe(403)
  })

  // A route with no session to check (the setup page's own action) has only this guard.
  // The restore upload is outside the proxy and applies the same guard itself:
  // see `src/app/setup/__tests__/restore-route.test.ts`.
  it('answers 403 to a cross-site or cross-port POST to a route with no session, and lets the app\'s own page through', () => {
    const restore = (headers: Record<string, string>) =>
      send('http://127.0.0.1:3917/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', ...headers },
      }).status

    expect(restore({ origin: 'https://evil.example' })).toBe(403)
    expect(restore({ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })).toBe(403)
    expect(restore({ 'sec-fetch-site': 'cross-site' })).toBe(403)
    expect(restore({ origin: 'null' })).toBe(403)
    expect(restore({ origin: 'http://127.0.0.1:3847', 'sec-fetch-site': 'same-site' })).toBe(403)
    expect(restore({ origin: 'http://localhost:3917', 'sec-fetch-site': 'same-site' })).toBe(403)
    expect(send('http://127.0.0.1:3917/setup', { method: 'POST', headers: { host: 'evil.example' } }).status).toBe(403)

    expect(restore({ origin: 'http://127.0.0.1:3917', 'sec-fetch-site': 'same-origin' })).toBe(200)
  })

  it('answers 403 to a POST whose Origin has another scheme', () => {
    expect(
      send('http://localhost/unlock', { method: 'POST', headers: { origin: 'https://localhost' } }).status
    ).toBe(403)
    expect(
      send('http://localhost/unlock', { method: 'POST', headers: { origin: 'http://localhost' } }).status
    ).toBe(200)
  })

  it('takes the scheme from X-Forwarded-Proto when a reverse proxy sets it', () => {
    process.env.REMOVE_ME_ALLOWED_HOSTS = 'nas.home.arpa'
    const post = (proto: string) =>
      send('http://nas.home.arpa/unlock', {
        method: 'POST',
        headers: { origin: 'https://nas.home.arpa', 'x-forwarded-proto': proto },
      }).status
    expect(post('https')).toBe(200)
    expect(post('http')).toBe(403)
  })

  it('honours an allowed host written with a port', () => {
    process.env.REMOVE_ME_ALLOWED_HOSTS = 'nas.home.arpa:8443'
    expect(send('http://nas.home.arpa:8443/setup').status).toBe(200)
    expect(send('http://nas.home.arpa:3000/setup').status).toBe(403)
  })

  it('passes on the real origin when the browser hid it on a same-origin form post', () => {
    const response = send('http://127.0.0.1:3917/unlock', {
      method: 'POST',
      headers: { origin: 'null', 'sec-fetch-site': 'same-origin' },
    })
    expect(response.status).toBe(200)
    expect(forwardedHeader(response, 'origin')).toBe('http://127.0.0.1:3917')

    const refused = send('http://127.0.0.1:3917/unlock', { method: 'POST', headers: { origin: 'null' } })
    expect(refused.status).toBe(403)
  })
})

describe('proxy: response headers', () => {
  const nonceOf = (response: Response) =>
    /'nonce-([A-Za-z0-9+/=]+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1]

  it('sets the policy, nosniff and no-referrer on a page', () => {
    const response = send('http://127.0.0.1:3917/setup')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('sets them on a refusal too', () => {
    const response = send('http://127.0.0.1:3917/setup', { headers: { host: 'evil.example' } })
    expect(response.status).toBe(403)
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('gives every response its own nonce, and tells the renderer which one', () => {
    const first = send('http://127.0.0.1:3917/setup')
    const second = send('http://127.0.0.1:3917/setup')
    expect(nonceOf(first)).toBeTruthy()
    expect(nonceOf(first)).not.toBe(nonceOf(second))
    // Next.js reads the nonce for its own script tags from the request's copy of the policy.
    expect(forwardedHeader(first, 'content-security-policy')).toBe(first.headers.get('content-security-policy'))
  })

  it('keeps the restored origin when it adds the policy to the request', () => {
    const response = send('http://127.0.0.1:3917/unlock', {
      method: 'POST',
      headers: { origin: 'null', 'sec-fetch-site': 'same-origin' },
    })
    expect(forwardedHeader(response, 'origin')).toBe('http://127.0.0.1:3917')
    expect(forwardedHeader(response, 'content-security-policy')).toContain(`'nonce-${nonceOf(response)}'`)
  })
})
