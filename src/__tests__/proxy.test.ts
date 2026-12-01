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
