/**
 * The guard in front of the framework (`../front.ts`): what it decides for
 * a request, the bytes it answers with, and how it behaves on a real
 * connection. The connections are to a server this file starts on a spare
 * loopback port; nothing else is contacted.
 */
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from 'node:http'
import { connect, type AddressInfo, type Socket } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { capBody, decide, frontListener, normalisedTarget, refuseUpgrade, serialiseAnswer, type FrontDecision } from '../front'
import { ORDINARY_MAX_BYTES, RESTORE_MAX_BYTES, RESTORE_TOO_LARGE, maxBodyBytes } from '../limits'

const saved = { ...process.env }

afterEach(() => {
  process.env = { ...saved }
})

const OWN = { host: '127.0.0.1:3000' }
const OWN_POST = { ...OWN, origin: 'http://127.0.0.1:3000', 'sec-fetch-site': 'same-origin' }
const CROSS_SITE = { ...OWN, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }

function ask(method: string, url: string, headers: Record<string, string | string[]>): FrontDecision {
  return decide({ method, url, headers })
}

function answered(decision: FrontDecision) {
  if (decision.pass) throw new Error('The request was passed on')
  return decision.answer
}

function expectSecurityHeaders(headers: Record<string, string>): void {
  expect(headers['Content-Security-Policy']).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/)
  expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'")
  expect(headers['X-Content-Type-Options']).toBe('nosniff')
  expect(headers['Referrer-Policy']).toBe('no-referrer')
  expect(headers['cache-control']).toBe('no-store')
}

describe('maxBodyBytes', () => {
  it('is 50 MB for the restore address and nothing else', () => {
    expect(RESTORE_MAX_BYTES).toBe(50 * 1024 * 1024)
    expect(maxBodyBytes('/setup/restore')).toBe(RESTORE_MAX_BYTES)
    for (const path of ['/setup/restore/', '/setup/restore/x', '/setup/restores', '/setup', '/x/setup/restore', '/SETUP/RESTORE', '/']) {
      expect(maxBodyBytes(path), path).toBe(ORDINARY_MAX_BYTES)
    }
  })

  it('is small everywhere else: the size the framework itself allows a form', () => {
    expect(ORDINARY_MAX_BYTES).toBe(1024 * 1024)
  })
})

describe('decide: who may ask', () => {
  it('passes the app\'s own requests on, with the cap for their address', () => {
    expect(ask('GET', '/dashboard', OWN)).toEqual({ pass: true, maxBodyBytes: ORDINARY_MAX_BYTES })
    expect(ask('POST', '/unlock', { ...OWN_POST, 'content-length': '120' })).toEqual({
      pass: true,
      maxBodyBytes: ORDINARY_MAX_BYTES,
    })
    expect(ask('POST', '/setup/restore', { ...OWN_POST, 'content-length': String(RESTORE_MAX_BYTES) })).toEqual({
      pass: true,
      maxBodyBytes: RESTORE_MAX_BYTES,
    })
    expect(ask('POST', '/setup/restore?again=1', OWN_POST)).toEqual({ pass: true, maxBodyBytes: RESTORE_MAX_BYTES })
  })

  it('refuses a foreign Host with 403 and the security headers, whatever is asked for', () => {
    for (const [method, url] of [
      ['GET', '/dashboard'],
      ['GET', '/dashboard/'],
      ['GET', '//dashboard'],
      ['HEAD', '/_next/static/chunks/x.js'],
      ['POST', '/setup/restore'],
    ]) {
      const answer = answered(ask(method, url, { host: 'evil.example' }))
      expect(answer.status, `${method} ${url}`).toBe(403)
      expect(answer.body).toBe('Forbidden')
      expect(answer.headers['content-type']).toBe('text/plain; charset=utf-8')
      expect(answer.headers.location).toBeUndefined()
      expectSecurityHeaders(answer.headers)
    }
    expect(answered(ask('GET', '/dashboard', {})).status).toBe(403)
  })

  it('refuses a cross-site or cross-origin post, like the guard inside the app', () => {
    expect(answered(ask('POST', '/unlock', CROSS_SITE)).status).toBe(403)
    expect(answered(ask('POST', '/unlock', { ...OWN, origin: 'http://127.0.0.1:3847' })).status).toBe(403)
    expect(answered(ask('POST', '/unlock', { ...OWN, 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect(answered(ask('DELETE', '/dashboard', { ...OWN, origin: 'null' })).status).toBe(403)
    // The browser's own form post from one of our pages: the Origin is hidden, the mark is the browser's.
    expect(ask('POST', '/unlock', { ...OWN, origin: 'null', 'sec-fetch-site': 'same-origin' }).pass).toBe(true)
  })

  it('gives every refusal a fresh nonce', () => {
    const first = answered(ask('GET', '/', { host: 'evil.example' })).headers['Content-Security-Policy']
    const second = answered(ask('GET', '/', { host: 'evil.example' })).headers['Content-Security-Policy']
    expect(first).not.toBe(second)
  })

  it('trusts X-Forwarded-Proto exactly as the guard inside the app does, and no other forwarded header', () => {
    process.env.REMOVE_ME_ALLOWED_HOSTS = 'nas.home.arpa'
    const behindTls = { host: 'nas.home.arpa', origin: 'https://nas.home.arpa' }
    expect(ask('POST', '/unlock', { ...behindTls, 'x-forwarded-proto': 'https' }).pass).toBe(true)
    expect(answered(ask('POST', '/unlock', behindTls)).status).toBe(403)
    // A forwarded host does not stand in for the Host header.
    expect(answered(ask('GET', '/', { host: 'evil.example', 'x-forwarded-host': '127.0.0.1:3000' })).status).toBe(403)
    expect(
      answered(ask('POST', '/unlock', { ...OWN, origin: 'https://evil.example', 'x-forwarded-host': 'evil.example' })).status
    ).toBe(403)
  })

  it('refuses a request target that is not a path on this server', () => {
    for (const url of ['http://127.0.0.1:3000/dashboard', 'https://evil.example/', '*', 'evil.example:443', '']) {
      const answer = answered(ask('GET', url, OWN))
      expect(answer.status, url).toBe(400)
      expectSecurityHeaders(answer.headers)
    }
  })

  it('refuses headers that cannot be read, without throwing', () => {
    const answer = answered(ask('GET', '/', { ...OWN, 'x-odd': 'line\nbreak' }))
    expect(answer.status).toBe(400)
    expectSecurityHeaders(answer.headers)
  })
})

describe('decide: the size of a body', () => {
  it('refuses a declared length over the cap with 413, before anything is read', () => {
    for (const path of ['/unlock', '/dashboard', '/profile', '/requests/abc', '/setup', '/setup/restore/x']) {
      const answer = answered(ask('POST', path, { ...OWN_POST, 'content-length': String(50 * 1024 * 1024) }))
      expect(answer.status, path).toBe(413)
      expect(answer.body).toBe('Content Too Large')
      expectSecurityHeaders(answer.headers)
    }
    expect(answered(ask('POST', '/unlock', { ...OWN_POST, 'content-length': String(ORDINARY_MAX_BYTES + 1) })).status).toBe(413)
    expect(ask('POST', '/unlock', { ...OWN_POST, 'content-length': String(ORDINARY_MAX_BYTES) }).pass).toBe(true)
  })

  it('applies the cap whatever the method', () => {
    expect(answered(ask('GET', '/dashboard', { ...OWN, 'content-length': String(ORDINARY_MAX_BYTES + 1) })).status).toBe(413)
  })

  it('answers an oversized restore in the words, and the form, of the restore address itself', () => {
    const answer = answered(ask('POST', '/setup/restore', { ...OWN_POST, 'content-length': String(RESTORE_MAX_BYTES + 1) }))
    expect(answer.status).toBe(413)
    expect(answer.headers['content-type']).toBe('application/json')
    expect(JSON.parse(answer.body)).toEqual({ ok: false, error: RESTORE_TOO_LARGE })
    expect(RESTORE_TOO_LARGE).toMatch(/larger than 50 MB/)
    expect(RESTORE_TOO_LARGE).toMatch(/Nothing was restored\.$/)
    expectSecurityHeaders(answer.headers)
  })

  it('refuses a cross-site post before it looks at its size', () => {
    expect(answered(ask('POST', '/unlock', { ...CROSS_SITE, 'content-length': String(50 * 1024 * 1024) })).status).toBe(403)
  })

  it('refuses a length that is not a number', () => {
    for (const length of ['12, 12', 'many', '-1', '1e3', '']) {
      expect(answered(ask('POST', '/unlock', { ...OWN_POST, 'content-length': length })).status, length).toBe(400)
    }
  })
})

describe('normalisedTarget', () => {
  it('leaves a normal path alone', () => {
    for (const url of ['/', '/dashboard', '/requests/abc?x=1', '/a/b/c', '/dashboard?next=//x/', '/?a=b\\c', '/_next/static/x.js']) {
      expect(normalisedTarget(url), url).toBeNull()
    }
  })

  it('takes a trailing slash off, makes repeated slashes one and backslashes slashes, and keeps the query', () => {
    expect(normalisedTarget('/dashboard/')).toBe('/dashboard')
    expect(normalisedTarget('//dashboard')).toBe('/dashboard')
    expect(normalisedTarget('/requests//abc///')).toBe('/requests/abc')
    expect(normalisedTarget('/a\\b')).toBe('/a/b')
    expect(normalisedTarget('/dashboard/?x=//y/')).toBe('/dashboard?x=//y/')
    expect(normalisedTarget('/dashboard/?a=1?b=2')).toBe('/dashboard?a=1?b=2')
    expect(normalisedTarget('//')).toBe('/')
    expect(normalisedTarget('/\\')).toBe('/')
  })

  it('never gives an address that could name another site', () => {
    for (const url of ['//evil.example', '//evil.example/', '/\\evil.example', '\\\\evil.example', '///evil.example//x/']) {
      const target = normalisedTarget(url.startsWith('/') ? url : `/${url}`)
      expect(target, url).toMatch(/^\/[^/\\]/)
    }
  })
})

describe('decide: the form of the path', () => {
  it('redirects the app\'s own request to the one form of the address, with the security headers', () => {
    for (const [url, location] of [
      ['/dashboard/', '/dashboard'],
      ['//dashboard', '/dashboard'],
      ['/dashboard/?tab=1', '/dashboard?tab=1'],
      ['/setup/restore/', '/setup/restore'],
    ]) {
      const answer = answered(ask('GET', url, OWN))
      expect(answer.status, url).toBe(308)
      expect(answer.headers.location).toBe(location)
      expectSecurityHeaders(answer.headers)
    }
  })

  it('redirects a post without reading it, whatever its size', () => {
    const answer = answered(ask('POST', '/setup/restore/', { ...OWN_POST, 'content-length': String(RESTORE_MAX_BYTES) }))
    expect(answer.status).toBe(308)
    expect(answer.headers.location).toBe('/setup/restore')
  })

  it('does not put anything but plain visible characters into the Location header', () => {
    for (const url of ['/café/', '/a\u0000b/', '/ /', '/a b/']) {
      const answer = answered(ask('GET', url, OWN))
      expect(answer.status, JSON.stringify(url)).toBe(400)
      expect(answer.headers.location).toBeUndefined()
    }
  })
})

describe('serialiseAnswer', () => {
  const answer = {
    status: 403,
    headers: { 'Content-Security-Policy': "default-src 'self'", 'content-type': 'text/plain; charset=utf-8' },
    body: 'Forbidden',
  }

  it('writes one whole HTTP/1.1 answer that closes the connection', () => {
    const text = serialiseAnswer(answer, 'POST').toString('latin1')
    const [head, body] = text.split('\r\n\r\n')
    const lines = head.split('\r\n')
    expect(lines[0]).toBe('HTTP/1.1 403 Forbidden')
    expect(lines).toContain("Content-Security-Policy: default-src 'self'")
    expect(lines).toContain('content-type: text/plain; charset=utf-8')
    expect(lines).toContain('content-length: 9')
    expect(lines).toContain('connection: close')
    expect(lines.some((line) => /^date: .+ GMT$/.test(line))).toBe(true)
    expect(body).toBe('Forbidden')
  })

  it('counts the length in bytes and sends no body to HEAD', () => {
    const text = serialiseAnswer({ ...answer, body: 'déjà' }, 'GET')
    expect(text.toString('latin1')).toContain('content-length: 6')
    expect(text.subarray(text.byteLength - 6).toString('utf8')).toBe('déjà')
    const head = serialiseAnswer(answer, 'HEAD').toString('latin1')
    expect(head.endsWith('\r\n\r\n')).toBe(true)
    expect(head).toContain('content-length: 9')
  })

  it('throws before it would write a header that could break out of its line', () => {
    expect(() => serialiseAnswer({ ...answer, headers: { location: '/a\r\nset-cookie: x=1' } }, 'GET')).toThrow()
    expect(() => serialiseAnswer({ ...answer, headers: { 'bad name': 'x' } }, 'GET')).toThrow()
    expect(() => serialiseAnswer({ ...answer, headers: { location: '/café' } }, 'GET')).toThrow()
    expect(() => serialiseAnswer({ ...answer, status: 299 }, 'GET')).toThrow()
  })
})

/** A server with the front before `app`, on a spare loopback port. */
async function serve(app: RequestListener, lingerMs = 150): Promise<{ server: Server; port: number; sockets: Socket[]; close(): Promise<void> }> {
  const server = createServer(frontListener(app, { lingerMs }))
  server.on('checkContinue', frontListener(app, { lingerMs, expectsContinue: true }))
  server.on('upgrade', (request, socket) => refuseUpgrade(request, socket as Socket, { lingerMs }))
  const sockets: Socket[] = []
  server.on('connection', (socket) => sockets.push(socket))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return {
    server,
    port,
    sockets,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

interface Exchange {
  /** Everything the server sent before the connection ended. */
  received: string
  /** Bytes this side managed to write. */
  sent: number
  /** Milliseconds until the connection ended. */
  took: number
}

/**
 * Writes `head`, then `chunks` one after another for as long as the
 * connection takes them, and gives back whatever the server sent.
 */
function exchange(port: number, head: string, chunks: Iterable<Buffer> = [], end = true): Promise<Exchange> {
  return new Promise((resolve) => {
    const started = Date.now()
    const socket = connect(port, '127.0.0.1')
    let received = ''
    let sent = 0
    socket.setEncoding('latin1')
    socket.on('data', (data) => (received += data))
    socket.on('error', () => {})
    socket.on('close', () => resolve({ received, sent, took: Date.now() - started }))
    socket.on('connect', () => {
      socket.write(head)
      const iterator = chunks[Symbol.iterator]()
      const write = () => {
        for (;;) {
          if (socket.destroyed || !socket.writable) return
          const next = iterator.next()
          if (next.done) {
            if (end) socket.end()
            return
          }
          sent += next.value.byteLength
          if (!socket.write(next.value)) {
            socket.once('drain', write)
            return
          }
        }
      }
      write()
    })
  })
}

function* zeros(megabytes: number): Generator<Buffer> {
  const piece = Buffer.alloc(64 * 1024)
  for (let count = 0; count < megabytes * 16; count += 1) yield piece
}

function* chunked(megabytes: number): Generator<Buffer> {
  const piece = Buffer.alloc(64 * 1024)
  const framed = Buffer.concat([Buffer.from(`${piece.byteLength.toString(16)}\r\n`), piece, Buffer.from('\r\n')])
  for (let count = 0; count < megabytes * 16; count += 1) yield framed
  yield Buffer.from('0\r\n\r\n')
}

const POST_HEAD = (path: string, extra: string[]) =>
  [`POST ${path} HTTP/1.1`, 'Host: 127.0.0.1:3000', 'Content-Type: application/octet-stream', ...extra, '', ''].join('\r\n')

describe('frontListener on a real connection', () => {
  let running: Awaited<ReturnType<typeof serve>> | undefined

  afterEach(async () => {
    await running?.close()
    running = undefined
  })

  it('hands an accepted request to the app as it came, and the app\'s answer goes back as it is', async () => {
    const seen: { method?: string; url?: string; host?: string; odd?: string; body: string }[] = []
    running = await serve((request: IncomingMessage, response: ServerResponse) => {
      let body = ''
      request.setEncoding('utf8')
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        seen.push({ method: request.method, url: request.url, host: request.headers.host, odd: request.headers['x-odd'] as string, body })
        response.writeHead(200, { 'set-cookie': ['a=1; HttpOnly', 'b=2; Path=/'], 'content-type': 'text/plain', 'x-from': 'app' })
        response.write('one ')
        setTimeout(() => response.end('two'), 20)
      })
    })
    const result = await exchange(
      running.port,
      [
        'POST /unlock?next=%2Fdashboard HTTP/1.1',
        'Host: LocalHost:3000',
        'Origin: http://localhost:3000',
        'X-Odd: kept  as   sent',
        'Content-Length: 5',
        'Connection: close',
        '',
        'hello',
      ].join('\r\n'),
      [],
      false
    )
    expect(seen).toEqual([{ method: 'POST', url: '/unlock?next=%2Fdashboard', host: 'LocalHost:3000', odd: 'kept  as   sent', body: 'hello' }])
    expect(result.received).toMatch(/^HTTP\/1\.1 200 OK\r\n/)
    expect(result.received.match(/^set-cookie: .+$/gim)).toEqual(['set-cookie: a=1; HttpOnly', 'set-cookie: b=2; Path=/'])
    expect(result.received).toContain('x-from: app')
    expect(result.received).toMatch(/one \r\n[^]*two/)
  })

  it('answers a refused 8 MB post with 403, reads next to none of it, never calls the app, and ends the connection', async () => {
    let called = 0
    running = await serve(() => {
      called += 1
    })
    const megabytes = 8
    const result = await exchange(
      running.port,
      POST_HEAD('/unlock', ['Origin: https://evil.example', 'Sec-Fetch-Site: cross-site', `Content-Length: ${megabytes * 1024 * 1024}`]),
      zeros(megabytes)
    )
    expect(result.received).toMatch(/^HTTP\/1\.1 403 Forbidden\r\n/)
    expect(result.received).toMatch(/content-security-policy: .*frame-ancestors 'none'/i)
    expect(result.received).toMatch(/x-content-type-options: nosniff/i)
    expect(result.received).toMatch(/referrer-policy: no-referrer/i)
    expect(result.received).toMatch(/connection: close/i)
    expect(result.received.endsWith('\r\n\r\nForbidden')).toBe(true)
    expect(called).toBe(0)
    // What the server took off the connection: the head and what fitted in its buffers, not the body.
    expect(running.sockets[0].bytesRead).toBeLessThan(1024 * 1024)
    expect(result.took).toBeLessThan(5000)
  })

  it('refuses an oversized post from the app\'s own origin by its declared length, before it is read', async () => {
    let called = 0
    running = await serve(() => {
      called += 1
    })
    const result = await exchange(
      running.port,
      POST_HEAD('/dashboard', ['Origin: http://127.0.0.1:3000', `Content-Length: ${8 * 1024 * 1024}`]),
      zeros(8)
    )
    expect(result.received).toMatch(/^HTTP\/1\.1 413 Content Too Large\r\n/)
    expect(result.received).toMatch(/content-security-policy:/i)
    expect(called).toBe(0)
    expect(running.sockets[0].bytesRead).toBeLessThan(1024 * 1024)
  })

  it('holds a body that gives no length until it has ended, and refuses one over the cap without the app ever seeing it', async () => {
    let called = 0
    running = await serve(() => {
      called += 1
    })
    const result = await exchange(
      running.port,
      POST_HEAD('/unlock', ['Origin: http://127.0.0.1:3000', 'Transfer-Encoding: chunked']),
      chunked(8)
    )
    expect(result.received).toMatch(/^HTTP\/1\.1 413 Content Too Large\r\n/)
    expect(result.received).toMatch(/content-security-policy:/i)
    // The framework is never handed the request, so it has nothing to read, wait for or report as aborted.
    expect(called).toBe(0)
    // It did not go on reading to throw the rest away.
    expect(running.sockets[0].bytesRead).toBeLessThan(ORDINARY_MAX_BYTES + 1024 * 1024)
  })

  it('streams a restore that gives no length to the app, and stops it at its own cap: the app gets no byte past it', async () => {
    let got = 0
    let ended = false
    let aborted = false
    running = await serve((request) => {
      request.on('data', (chunk: Buffer) => (got += chunk.byteLength))
      request.on('end', () => (ended = true))
      request.on('aborted', () => (aborted = true))
    })
    const result = await exchange(
      running.port,
      POST_HEAD('/setup/restore', ['Origin: http://127.0.0.1:3000', 'Transfer-Encoding: chunked']),
      chunked(RESTORE_MAX_BYTES / (1024 * 1024) + 2)
    )
    expect(result.received).toMatch(/^HTTP\/1\.1 413 Content Too Large\r\n/)
    expect(got).toBeLessThanOrEqual(RESTORE_MAX_BYTES)
    expect(got).toBeGreaterThan(RESTORE_MAX_BYTES - 128 * 1024)
    // The restore address sees what it sees when any client goes away part-way, and handles that itself.
    await vi.waitFor(() => expect(aborted).toBe(true))
    expect(ended).toBe(false)
  })

  it('lets a body that gives no length through whole when it is within the cap', async () => {
    let got = 0
    running = await serve((request, response) => {
      request.on('data', (chunk: Buffer) => (got += chunk.byteLength))
      request.on('end', () => response.end('ok'))
    })
    const result = await exchange(
      running.port,
      POST_HEAD('/unlock', ['Origin: http://127.0.0.1:3000', 'Transfer-Encoding: chunked', 'Connection: close']),
      [Buffer.from('5\r\nhello\r\n'), Buffer.from('6\r\n world\r\n'), Buffer.from('0\r\n\r\n')],
      false
    )
    expect(got).toBe(11)
    expect(result.received).toMatch(/^HTTP\/1\.1 200 OK\r\n/)
  })

  it('does not invite a body it is about to refuse (Expect: 100-continue), and does invite one it accepts', async () => {
    let got = ''
    running = await serve((request, response) => {
      request.setEncoding('utf8')
      request.on('data', (chunk) => (got += chunk))
      request.on('end', () => response.end('ok'))
    })
    const refused = await exchange(
      running.port,
      POST_HEAD('/unlock', ['Origin: https://evil.example', 'Expect: 100-continue', 'Content-Length: 5']),
      [],
      false
    )
    expect(refused.received).toMatch(/^HTTP\/1\.1 403 Forbidden\r\n/)
    expect(refused.received).not.toContain('100 Continue')

    const accepted = await exchange(
      running.port,
      POST_HEAD('/unlock', ['Origin: http://127.0.0.1:3000', 'Expect: 100-continue', 'Content-Length: 5', 'Connection: close']) + 'hello',
      [],
      false
    )
    expect(accepted.received).toMatch(/^HTTP\/1\.1 100 Continue\r\n\r\nHTTP\/1\.1 200 OK\r\n/)
    expect(got).toBe('hello')
  })

  it('closes the connection, and writes nothing out of turn, for a refused request sent behind one still being answered', async () => {
    let release: (() => void) | undefined
    running = await serve((request, response) => {
      release = () => response.end('first')
    })
    const pending = exchange(
      running.port,
      'GET /slow HTTP/1.1\r\nHost: 127.0.0.1:3000\r\n\r\n' + 'GET /dashboard HTTP/1.1\r\nHost: evil.example\r\n\r\n',
      [],
      false
    )
    const result = await pending
    expect(result.received).toBe('')
    expect(release).toBeDefined()
  })

  it('refuses every protocol upgrade itself: a foreign Host with 403, the app\'s own with 400', async () => {
    let called = 0
    running = await serve(() => {
      called += 1
    })
    const upgrade = (host: string) =>
      exchange(
        running!.port,
        [`GET /_next/hmr HTTP/1.1`, `Host: ${host}`, 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13', '', ''].join('\r\n'),
        [],
        false
      )
    const foreign = await upgrade('evil.example')
    expect(foreign.received).toMatch(/^HTTP\/1\.1 403 Forbidden\r\n/)
    expect(foreign.received).toMatch(/content-security-policy:/i)
    const own = await upgrade('127.0.0.1:3000')
    expect(own.received).toMatch(/^HTTP\/1\.1 400 Bad Request\r\n/)
    expect(own.received).toMatch(/content-security-policy:/i)
    expect(called).toBe(0)
  })
})

describe('capBody', () => {
  it('is exact to the byte', async () => {
    const got: number[] = []
    const overflowed: number[] = []
    const server = createServer((request, response) => {
      let total = 0
      capBody(request, 10, () => {
        overflowed.push(total)
        request.socket.destroy()
      })
      request.on('data', (chunk: Buffer) => (total += chunk.byteLength))
      request.on('end', () => {
        got.push(total)
        response.end()
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    const head = 'POST / HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n'
    await exchange(port, head + 'a\r\n0123456789\r\n0\r\n\r\n', [], false)
    await exchange(port, head + 'a\r\n0123456789\r\n1\r\nx\r\n0\r\n\r\n', [], false)
    await new Promise<void>((resolve) => server.close(() => resolve()))
    expect(got).toEqual([10])
    expect(overflowed).toEqual([10])
  })
})
