/**
 * POST /setup/restore: the upload of a backup file, before any vault (and
 * so any session) exists.
 *
 * The route is outside the proxy (so that Next.js does not keep a copy of
 * the upload in memory), which means nothing stands in front of it: it
 * applies the Host and Origin guard itself, before it reads a byte of the
 * body, and sets the security headers on everything it answers.
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)

import { closeDb, deleteDatabaseFiles, getDbPath } from '@/lib/db'
import { openBackup } from '@/lib/db/backup'
import { RESTORE_MAX_BYTES, streamChunks } from '@/lib/db/restore'
import { SESSION_COOKIE, getVaultStatus } from '@/lib/vault'
import { createVault, lockVault, unlockVault } from '@/lib/vault/core'
import { jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { config as proxyConfig } from '@/proxy'
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from '../restore/route'

const PASSPHRASE = 'correct horse battery staple'
const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }
const URL = 'http://127.0.0.1:3917/setup/restore'
const HOST = '127.0.0.1:3917'
const savedHosts = process.env.REMOVE_ME_ALLOWED_HOSTS

let data: TestDataDir
let backup: Buffer

function upload(body: BodyInit | null, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request(URL, {
      method: 'POST',
      // What the app's own page sends, unless the test says otherwise.
      headers: { host: HOST, 'content-type': 'application/octet-stream', ...headers },
      body,
      // Node needs this for a request with a body that is a stream.
      ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
    } as RequestInit)
  )
}

async function answer(response: Response): Promise<{ status: number; ok?: boolean; error?: string }> {
  expect(response.headers.get('cache-control')).toBe('no-store')
  return { status: response.status, ...((await response.json()) as { ok?: boolean; error?: string }) }
}

beforeEach(async () => {
  data = useTestDataDir('restore-route')
  const { sessionToken } = await createVault(PASSPHRASE, FAST)
  jar.set(SESSION_COOKIE, sessionToken)
  const chunks: Uint8Array[] = []
  for await (const chunk of streamChunks(openBackup().stream)) chunks.push(chunk)
  backup = Buffer.concat(chunks)
  lockVault()
  deleteDatabaseFiles()
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
  if (savedHosts === undefined) delete process.env.REMOVE_ME_ALLOWED_HOSTS
  else process.env.REMOVE_ME_ALLOWED_HOSTS = savedHosts
})

/** A body that counts how often it is asked for bytes, and never ends by itself. */
function countingBody(): { body: ReadableStream<Uint8Array>; pulled: () => number } {
  let pulled = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1
      controller.enqueue(new Uint8Array(64 * 1024))
    },
  })
  return { body, pulled: () => pulled }
}

function expectSecurityHeaders(response: Response): void {
  expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  expect(response.headers.get('content-security-policy')).toContain("default-src 'self'")
  expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  expect(response.headers.get('cache-control')).toBe('no-store')
}

describe('POST /setup/restore', () => {
  it('restores a backup and leaves the vault locked, even for a browser that still has an old cookie', async () => {
    expect(await answer(await upload(new Uint8Array(backup)))).toEqual({ status: 200, ok: true })

    expect(readdirSync(data.dir)).toEqual(['remove-me.db'])
    expect(await getVaultStatus()).toBe('locked')
    expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()
  })

  it('refuses while a vault exists, and says to delete it first', async () => {
    await createVault('another passphrase entirely', FAST)
    const result = await answer(await upload(new Uint8Array(backup)))
    expect(result.status).toBe(409)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/already.*Delete everything/i)
    lockVault()
    expect(await unlockVault({ passphrase: 'another passphrase entirely' })).not.toBeNull()
  })

  it('says why a file is refused, and writes nothing', async () => {
    const text = await answer(await upload('This is a text file, not a backup.\n'.repeat(20)))
    expect(text).toMatchObject({ status: 400, ok: false })
    expect(text.error).toMatch(/not a database file/i)

    const empty = await answer(await upload(new Uint8Array(0)))
    expect(empty).toMatchObject({ status: 400, ok: false })
    expect(empty.error).toMatch(/empty/i)

    for (const result of [text, empty]) expect(result.error).toMatch(/Nothing was restored/)
    expect(readdirSync(data.dir)).toEqual([])
    expect(existsSync(getDbPath())).toBe(false)
  })

  it('says so when a backup’s key settings ask for more work to unlock than this version uses', async () => {
    const path = join(data.dir, '..', `costly-${process.pid}.db`)
    writeFileSync(path, backup)
    const db = new DatabaseSync(path)
    db.prepare('UPDATE vault_meta SET kdf_params = ?').run(JSON.stringify({ N: 2 ** 20, r: 16, p: 4, normalisation: 'NFKC' }))
    db.close()
    const costly = readFileSync(path)
    rmSync(path)

    const result = await answer(await upload(new Uint8Array(costly)))
    expect(result).toMatchObject({ status: 400, ok: false })
    expect(result.error).toBe(
      'That backup asks for more work to unlock than this version of remove-me allows: its key settings would make every try of the passphrase take more memory or more time than this version’s own (about 128 MB). This version never writes settings like those, so the file was changed, or made by another version of the app. Nothing was restored.'
    )
    expect(readdirSync(data.dir)).toEqual([])
  })

  it('refuses a file that says it is over 50 MB without reading it', async () => {
    let pulled = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1
        controller.enqueue(new Uint8Array(1024))
      },
    })
    const result = await answer(await upload(body, { 'content-length': String(RESTORE_MAX_BYTES + 1) }))
    expect(result).toMatchObject({ status: 413, ok: false })
    expect(result.error).toMatch(/50 MB/)
    // At most what the stream fetched ahead by itself.
    expect(pulled).toBeLessThanOrEqual(1)
    expect(readdirSync(data.dir)).toEqual([])
  })

  it('refuses a file that turns out to be over 50 MB, whatever it said', async () => {
    const megabyte = new Uint8Array(1024 * 1024)
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1
        controller.enqueue(megabyte)
      },
    })
    const result = await answer(await upload(body, { 'content-length': '1000' }))
    expect(result).toMatchObject({ status: 413, ok: false })
    expect(sent).toBeLessThan(60)
    expect(readdirSync(data.dir)).toEqual([])
  })

  it('takes only raw bytes: a form post or JSON is refused before anything is read', async () => {
    const formPost = new FormData()
    formPost.set('file', new Blob([new Uint8Array(backup)]), '../../remove-me.db')
    const asForm = await POST(new Request(URL, { method: 'POST', headers: { host: HOST }, body: formPost }))
    expect((await answer(asForm)).status).toBe(415)

    expect((await answer(await upload(new Uint8Array(backup), { 'content-type': 'application/json' }))).status).toBe(415)
    expect((await answer(await upload(new Uint8Array(backup), { 'content-type': 'text/plain' }))).status).toBe(415)
    expect(readdirSync(data.dir)).toEqual([])
  })

  it('refuses a request the browser marks as coming from another site or another origin', async () => {
    // Stricter than the guard every route has: a page on another port of
    // this machine, or an address typed in, is not this app's own page either.
    for (const site of ['same-site', 'none']) {
      const response = await upload(new Uint8Array(backup), { 'sec-fetch-site': site })
      expect((await answer(response)).status, site).toBe(403)
    }
    const crossSite = await upload(new Uint8Array(backup), { 'sec-fetch-site': 'cross-site' })
    expect(crossSite.status).toBe(403)
    expect(readdirSync(data.dir)).toEqual([])

    const sameOrigin = await upload(new Uint8Array(backup), { 'sec-fetch-site': 'same-origin' })
    expect((await answer(sameOrigin)).status).toBe(200)
  })

  it('never repeats anything from the file in its answer', async () => {
    const marked = 'Zebediah Quartermaine '.repeat(50)
    const response = await upload(marked)
    expect(await response.text()).not.toContain('Zebediah')
  })

})

describe('POST /setup/restore: its own Host and Origin guard', () => {
  /** Posts a body that would be read for ever, and says how much of it was asked for. */
  async function refused(headers: Record<string, string>, omit: string[] = []): Promise<{ status: number; pulled: number }> {
    const { body, pulled } = countingBody()
    const all: Record<string, string> = { host: HOST, 'content-type': 'application/octet-stream', ...headers }
    for (const name of omit) delete all[name]
    const response = await POST(new Request(URL, { method: 'POST', headers: all, body, duplex: 'half' } as RequestInit))
    expectSecurityHeaders(response)
    expect(await response.text()).toBe('Forbidden')
    await body.cancel().catch(() => {})
    return { status: response.status, pulled: pulled() }
  }

  /** Refused, and at most the one piece a stream fetches ahead by itself was ever asked for. */
  async function expectRefusedUnread(headers: Record<string, string>, omit: string[] = []): Promise<void> {
    const result = await refused(headers, omit)
    expect(result.status, JSON.stringify(headers)).toBe(403)
    expect(result.pulled, JSON.stringify(headers)).toBeLessThanOrEqual(1)
    expect(readdirSync(data.dir)).toEqual([])
  }

  it('refuses a foreign Host before any byte of the body is read or stored', async () => {
    await expectRefusedUnread({ host: 'evil.example' })
    await expectRefusedUnread({ host: 'evil.example:3917', origin: 'http://evil.example:3917', 'sec-fetch-site': 'same-origin' })
    // A name made to resolve to this machine (DNS rebinding) is still not this app's name.
    await expectRefusedUnread({ host: 'localhost.evil.example' })
    await expectRefusedUnread({}, ['host'])
    await expectRefusedUnread({ host: 'not a host' })
  })

  it('refuses a foreign Origin before any byte of the body is read or stored', async () => {
    await expectRefusedUnread({ origin: 'https://evil.example' })
    await expectRefusedUnread({ origin: 'http://127.0.0.1:3847' })
    await expectRefusedUnread({ origin: 'http://localhost:3917' })
    await expectRefusedUnread({ origin: 'https://127.0.0.1:3917' })
    // An Origin the browser hid is taken only with the browser's own word that it is ours.
    await expectRefusedUnread({ origin: 'null' })
  })

  it('refuses a post the browser marks as cross-site before any byte of the body is read or stored', async () => {
    await expectRefusedUnread({ 'sec-fetch-site': 'cross-site' })
    await expectRefusedUnread({ 'sec-fetch-site': 'cross-site', origin: 'http://127.0.0.1:3917' })
    await expectRefusedUnread({ 'sec-fetch-site': 'Cross-Site' })
  })

  it('takes the app\'s own page: the same origin, with or without the browser\'s marks', async () => {
    const withMarks = await upload(new Uint8Array(backup), { origin: 'http://127.0.0.1:3917', 'sec-fetch-site': 'same-origin' })
    expectSecurityHeaders(withMarks)
    expect((await answer(withMarks)).status).toBe(200)
  })

  it('honours REMOVE_ME_ALLOWED_HOSTS and X-Forwarded-Proto the way the proxy does', async () => {
    const viaProxy = { host: 'nas.home.arpa', origin: 'https://nas.home.arpa', 'x-forwarded-proto': 'https' }
    await expectRefusedUnread(viaProxy)

    process.env.REMOVE_ME_ALLOWED_HOSTS = 'nas.home.arpa'
    await expectRefusedUnread({ ...viaProxy, 'x-forwarded-proto': 'http' })
    expect((await answer(await upload(new Uint8Array(backup), viaProxy))).status).toBe(200)
  })

  it('puts the security headers on every answer, whatever it is', async () => {
    const cases: Response[] = [
      await upload('not a backup'),
      await upload(new Uint8Array(0)),
      await upload(new Uint8Array(backup), { 'content-type': 'text/plain' }),
      await upload(new Uint8Array(backup), { 'sec-fetch-site': 'same-site' }),
      await upload(new Uint8Array(backup), { 'content-length': String(RESTORE_MAX_BYTES + 1) }),
      await upload(new Uint8Array(backup)),
      await upload(new Uint8Array(backup)), // a vault now exists: 409
    ]
    expect(cases.map((response) => response.status)).toEqual([400, 400, 415, 403, 413, 200, 409])
    for (const response of cases) expectSecurityHeaders(response)
  })

  it('answers every other method itself, with the same guard and headers', async () => {
    for (const handler of [GET, HEAD, PUT, PATCH, DELETE, OPTIONS]) {
      const method = handler.name
      const ours = await handler(new Request(URL, { method, headers: { host: HOST } }))
      expect(ours.status, method).toBe(405)
      expect(ours.headers.get('allow')).toBe('POST')
      expectSecurityHeaders(ours)

      const foreign = await handler(new Request(URL, { method, headers: { host: 'evil.example' } }))
      expect(foreign.status, method).toBe(403)
      expectSecurityHeaders(foreign)
    }
    expect(readdirSync(data.dir)).toEqual([])
  })
})

describe('the restore route and the proxy', () => {
  /** How Next.js reads a matcher: a pattern for the whole path. */
  const matches = (path: string) => proxyConfig.matcher.some((source) => new RegExp(`^${source}$`).test(path))

  it('keeps the proxy off the restore route, so that the upload is not copied into memory', () => {
    expect(matches('/setup/restore')).toBe(false)
  })

  it('keeps the proxy on everything else, pages and files alike', () => {
    for (const path of [
      '/',
      '/setup',
      '/setup/',
      '/setup/restore/',
      '/setup/restore/more',
      '/setup/restored',
      '/unlock',
      '/settings/backup',
      '/requests/abc',
      '/healthz',
      '/vault/status',
      '/_next/static/chunks/main.js',
      '/favicon.ico',
      '/x/setup/restore',
    ]) {
      expect(matches(path), path).toBe(true)
    }
  })

  it('leaves the server\'s own limit on the request bodies it copies at its default', async () => {
    const config = (await import('../../../../next.config')).default
    // 10 MB unless set. The restore upload does not depend on it: it is not copied at all.
    expect(config.experimental?.proxyClientMaxBodySize).toBeUndefined()
  })
})
