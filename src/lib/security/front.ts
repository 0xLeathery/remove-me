/**
 * The guard in front of the framework, for the production server
 * (`src/server/standalone.ts`). It sees every request before Next.js does
 * and decides, from the request line and the headers alone:
 *
 * - who may ask: the Host, Origin and `Sec-Fetch-Site` checks, by the very
 *   function the guard inside the app uses (`guardRequest`);
 * - the form of the path: a trailing slash, repeated slashes and
 *   backslashes are redirected here, with the security headers, and only
 *   for a request that passed the first check (Next.js redirects them
 *   before the guard inside the app runs, and without the headers);
 * - the size of the body: a declared length over the cap for the address
 *   is refused, and a body that gives no length is counted as it arrives
 *   and stopped at the same cap (held until it has ended, for every
 *   address but the restore address, so the framework never sees one that
 *   is refused).
 *
 * A request that passes is handed to the framework as it came: the same
 * request object, so its Host, method, path, headers and body are exactly
 * what the client sent, and the framework's answer goes back as it is. The
 * guard inside the app (`src/proxy.ts`, and the restore address's own) still
 * runs: this is a first layer, not a replacement.
 *
 * Why it exists: Next.js reads a request's whole body before the guard
 * inside the app can refuse it. A refused 50 MB post cost the server about
 * 20 MB each time (M3c, finding D1).
 *
 * **An answer made here closes the connection, and does not read the
 * body.** It is written to the socket directly, the socket's sending side
 * is closed, and nothing is read while the client catches up: the body
 * stays in the client's and the kernel's buffers and is dropped with the
 * connection. Answering through the response object would make Node.js
 * read the rest of the body to throw it away (which is what made the
 * server's memory grow), and closing at once would often reset the
 * connection before the client had read the answer. The connection is
 * destroyed after `LINGER_MS`, or as soon as the client closes it.
 *
 * Only relative imports and Node's own modules: this file is compiled by
 * itself for the production server (`scripts/prepare-standalone.mjs`).
 */
import type { IncomingHttpHeaders, IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { forbidden, guardRequest, newSecurityHeaders } from './guard'
import { RESTORE_PATH, RESTORE_TOO_LARGE, maxBodyBytes } from './limits'

/** How long a connection the front has answered is kept, unread, so that the answer arrives. */
export const LINGER_MS = 500

/** An answer the front gives by itself. */
export interface FrontAnswer {
  status: number
  headers: Record<string, string>
  body: string
}

export type FrontDecision =
  /** Hand the request to the framework; its body may be at most this many bytes. */
  | { pass: true; maxBodyBytes: number }
  | { pass: false; answer: FrontAnswer }

/** The statuses the front answers with, and what it calls them. */
const REASONS: Record<number, string> = {
  308: 'Permanent Redirect',
  400: 'Bad Request',
  403: 'Forbidden',
  413: 'Content Too Large',
}

/** Visible ASCII, the only characters the front puts into a `Location` header. */
const PLAIN_PATH = /^\/[\x21-\x7e]*$/
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/
const HEADER_VALUE = /^[\x20-\x7e]*$/
const DIGITS = /^\d+$/

/** A plain-text answer with the security headers, in the form of the guard's own 403. */
function plainAnswer(status: number): FrontAnswer {
  const refusal = forbidden(newSecurityHeaders().headers)
  return {
    status,
    headers: refusal.init.headers as Record<string, string>,
    body: status === 403 ? refusal.body : REASONS[status],
  }
}

function plain(status: number): FrontDecision {
  return { pass: false, answer: plainAnswer(status) }
}

function redirect(location: string): FrontDecision {
  return {
    pass: false,
    answer: {
      status: 308,
      headers: { ...newSecurityHeaders().headers, location, 'cache-control': 'no-store' },
      body: '',
    },
  }
}

/** Too large: for the restore address, in the words and the form that address itself answers with. */
function tooLargeAnswer(pathname: string): FrontAnswer {
  if (pathname !== RESTORE_PATH) return plainAnswer(413)
  return {
    status: 413,
    headers: { ...newSecurityHeaders().headers, 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify({ ok: false, error: RESTORE_TOO_LARGE }),
  }
}

/** The path of a request target, without its query. */
function pathOf(target: string): string {
  const mark = target.indexOf('?')
  return mark === -1 ? target : target.slice(0, mark)
}

/** Node's headers as the `Headers` the guard reads. Throws for a value `Headers` will not hold. */
function toHeaders(raw: IncomingHttpHeaders): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined) continue
    for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one)
  }
  return headers
}

/**
 * The one form of an address: no trailing slash (but for `/` itself), no
 * repeated slashes, no backslashes. The query is kept as it is. These are
 * the forms Next.js would redirect by itself.
 *
 * @param target the request target as sent, starting with `/`
 * @returns the address to redirect to, or `null` when `target` is already in that form
 */
export function normalisedTarget(target: string): string | null {
  const mark = target.indexOf('?')
  const path = mark === -1 ? target : target.slice(0, mark)
  const query = mark === -1 ? '' : target.slice(mark)
  let normal = path.replace(/\\/g, '/').replace(/\/\/+/g, '/')
  if (normal.length > 1 && normal.endsWith('/')) normal = normal.slice(0, -1)
  return normal === path ? null : normal + query
}

/**
 * What to do with a request, from its request line and headers. Reads no
 * body and keeps no state.
 */
export function decide(request: { method: string; url: string; headers: IncomingHttpHeaders }): FrontDecision {
  let headers: Headers
  try {
    headers = toHeaders(request.headers)
  } catch {
    return plain(400)
  }

  // Who may ask. The front listens on plain http; a reverse proxy that
  // terminates TLS says so with `X-Forwarded-Proto`, which the guard reads
  // here exactly as it does inside the app.
  if (!guardRequest({ method: request.method, headers }, 'http:').allowed) return plain(403)

  // Only a path on this server (not `http://…`, `*` or `host:port`).
  if (!request.url.startsWith('/')) return plain(400)

  const normal = normalisedTarget(request.url)
  if (normal !== null) return PLAIN_PATH.test(normal) ? redirect(normal) : plain(400)

  const pathname = pathOf(request.url)
  const limit = maxBodyBytes(pathname)
  const declared = headers.get('content-length')
  if (declared !== null) {
    if (!DIGITS.test(declared)) return plain(400)
    if (Number(declared) > limit) return { pass: false, answer: tooLargeAnswer(pathname) }
  }
  return { pass: true, maxBodyBytes: limit }
}

/**
 * One whole HTTP/1.1 answer as bytes, closing the connection.
 *
 * @throws when a header could not be written safely on one line (a line
 *   break, or anything but visible ASCII), so that such an answer is never
 *   sent
 */
export function serialiseAnswer(answer: FrontAnswer, method: string): Buffer {
  const reason = REASONS[answer.status]
  if (!reason) throw new Error(`The front does not answer with status ${answer.status}`)
  const body = Buffer.from(answer.body, 'utf8')
  const headers: Record<string, string> = {
    ...answer.headers,
    'content-length': String(body.byteLength),
    connection: 'close',
    date: new Date().toUTCString(),
  }
  const lines = [`HTTP/1.1 ${answer.status} ${reason}`]
  for (const [name, value] of Object.entries(headers)) {
    if (!HEADER_NAME.test(name) || !HEADER_VALUE.test(value)) throw new Error(`The header ${JSON.stringify(name)} cannot be sent`)
    lines.push(`${name}: ${value}`)
  }
  const head = Buffer.from(`${lines.join('\r\n')}\r\n\r\n`, 'latin1')
  return method.toUpperCase() === 'HEAD' ? head : Buffer.concat([head, body])
}

/**
 * Writes `answer` to the connection, closes its sending side, and destroys
 * it after `lingerMs` (or when the client closes it). Nothing more is read
 * from it.
 */
function closeWith(socket: Socket, answer: FrontAnswer, method: string, lingerMs: number): void {
  let bytes: Buffer
  try {
    bytes = serialiseAnswer(answer, method)
  } catch {
    socket.destroy()
    return
  }
  socket.end(bytes)
  const timer = setTimeout(() => socket.destroy(), lingerMs)
  timer.unref()
  socket.once('close', () => clearTimeout(timer))
}

/**
 * Answers a request from the front.
 *
 * On one connection, answers go out in the order the requests came. When an
 * earlier request on this connection is still being answered (a client that
 * sends requests without waiting, which no browser does), the response
 * object has not been given the socket yet: writing now would put this
 * answer in front of that one. The connection is destroyed instead.
 */
function answerRequest(request: IncomingMessage, response: ServerResponse, answer: FrontAnswer, lingerMs: number): void {
  const socket = request.socket
  if (response.socket !== socket || response.headersSent) {
    socket.destroy()
    return
  }
  closeWith(socket, answer, request.method ?? 'GET', lingerMs)
}

/**
 * Counts a body as it arrives and stops it at `maxBytes`: the chunk that
 * would take it over the cap is not passed on, and `overflow` is called
 * once. For a body that gives no length (`Transfer-Encoding: chunked`); a
 * declared length is held to by Node's parser.
 *
 * Node's parser hands each piece of a body to the request with
 * `request.push(chunk)`. Counting there is the one place that sees every
 * byte before whoever reads the request does, without reading it for them.
 */
export function capBody(request: IncomingMessage, maxBytes: number, overflow: () => void): void {
  let received = 0
  let over = false
  const push = request.push
  request.push = function countingPush(this: IncomingMessage, chunk: unknown, encoding?: BufferEncoding): boolean {
    if (over) return false
    if (chunk !== null && chunk !== undefined) {
      received += typeof chunk === 'string' ? Buffer.byteLength(chunk, encoding) : (chunk as Uint8Array).byteLength
      if (received > maxBytes) {
        over = true
        // Whoever reads the request asks for more through `_read`, which
        // would start the socket again. Nothing more is to be read.
        request._read = () => {}
        overflow()
        return false
      }
    }
    return push.call(this, chunk, encoding)
  }
}

/**
 * Holds a body that gives no length until it has ended, counting it, and
 * only then hands the request on (`ready`): the reader then gets every
 * byte as it came. A body that goes over `maxBytes` is never handed on:
 * `overflow` is called once, and nothing more is read.
 *
 * For every address but the restore address, whose cap is 50 MB and which
 * writes its upload to disk as it arrives (`capBody`). Here the cap is 1 MB,
 * so at most that is held. The framework is given the request only once it
 * is whole, so a body refused at the cap is one it never saw: it has
 * nothing to read, wait for, or report as aborted when the connection is
 * closed.
 */
export function holdBody(request: IncomingMessage, maxBytes: number, overflow: () => void, ready: () => void): void {
  const push = request.push
  const held: unknown[] = []
  let received = 0
  let over = false
  request.push = function holdingPush(this: IncomingMessage, chunk: unknown, encoding?: BufferEncoding): boolean {
    if (over) return false
    if (chunk === null || chunk === undefined) {
      // The whole body is here and within the cap: give it to the reader as it came.
      request.push = push
      for (const piece of held) push.call(this, piece, encoding)
      push.call(this, chunk, encoding)
      ready()
      return false
    }
    received += typeof chunk === 'string' ? Buffer.byteLength(chunk, encoding) : (chunk as Uint8Array).byteLength
    if (received > maxBytes) {
      over = true
      held.length = 0
      request._read = () => {}
      overflow()
      return false
    }
    held.push(chunk)
    return true
  }
}

export interface FrontOptions {
  /** See `LINGER_MS`. */
  lingerMs?: number
  /**
   * For the server's `checkContinue` event: the client waits for
   * `100 Continue` before it sends the body. It is sent only for a request
   * that passes, so a refused body is never asked for.
   */
  expectsContinue?: boolean
}

/**
 * The request listener for the production server: `app` (the framework's
 * handler) is called only for a request that passes, with the request and
 * the response as Node made them.
 */
export function frontListener(app: RequestListener, options: FrontOptions = {}): RequestListener {
  const lingerMs = options.lingerMs ?? LINGER_MS
  return (request, response) => {
    const url = request.url ?? ''
    const decision = decide({ method: request.method ?? '', url, headers: request.headers })
    if (!decision.pass) {
      answerRequest(request, response, decision.answer, lingerMs)
      return
    }
    if (options.expectsContinue) response.writeContinue()
    if (request.headers['transfer-encoding'] !== undefined) {
      const tooLarge = () => answerRequest(request, response, tooLargeAnswer(pathOf(url)), lingerMs)
      if (pathOf(url) === RESTORE_PATH) {
        capBody(request, decision.maxBodyBytes, tooLarge)
      } else {
        holdBody(request, decision.maxBodyBytes, tooLarge, () => app(request, response))
        return
      }
    }
    app(request, response)
  }
}

/**
 * For the server's `upgrade` event. The production app has no WebSockets
 * (only `next dev` uses one, for hot reloading), so every request to change
 * protocol is answered here and none reaches the framework: 403 for one the
 * guard refuses, 400 for the rest.
 */
export function refuseUpgrade(request: IncomingMessage, socket: Socket, options: FrontOptions = {}): void {
  const decision = decide({ method: request.method ?? '', url: request.url ?? '', headers: request.headers })
  const answer = !decision.pass && decision.answer.status === 403 ? decision.answer : plainAnswer(400)
  closeWith(socket, answer, request.method ?? 'GET', options.lingerMs ?? LINGER_MS)
}
