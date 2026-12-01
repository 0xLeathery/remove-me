/**
 * POST /setup/restore: the upload of a backup file, before any vault (and
 * so any session) exists. The Host and Origin guard in `src/proxy.ts` is
 * what stands in front of it; `src/__tests__/proxy.test.ts` shows that a
 * cross-site POST to this address never reaches the handler.
 */
import { existsSync, readdirSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)

import { closeDb, deleteDatabaseFiles, getDbPath } from '@/lib/db'
import { openBackup } from '@/lib/db/backup'
import { RESTORE_MAX_BYTES, streamChunks } from '@/lib/db/restore'
import { SESSION_COOKIE, getVaultStatus } from '@/lib/vault'
import { createVault, lockVault, unlockVault } from '@/lib/vault/core'
import { jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { POST } from '../restore/route'

const PASSPHRASE = 'correct horse battery staple'
const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }
const URL = 'http://127.0.0.1:3917/setup/restore'

let data: TestDataDir
let backup: Buffer

function upload(body: BodyInit | null, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request(URL, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', ...headers },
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
})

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
    const asForm = await POST(new Request(URL, { method: 'POST', body: formPost }))
    expect((await answer(asForm)).status).toBe(415)

    expect((await answer(await upload(new Uint8Array(backup), { 'content-type': 'application/json' }))).status).toBe(415)
    expect((await answer(await upload(new Uint8Array(backup), { 'content-type': 'text/plain' }))).status).toBe(415)
    expect(readdirSync(data.dir)).toEqual([])
  })

  it('refuses a request the browser marks as coming from another site or another origin', async () => {
    for (const site of ['cross-site', 'same-site', 'none']) {
      const response = await upload(new Uint8Array(backup), { 'sec-fetch-site': site })
      expect((await answer(response)).status, site).toBe(403)
    }
    expect(readdirSync(data.dir)).toEqual([])

    const sameOrigin = await upload(new Uint8Array(backup), { 'sec-fetch-site': 'same-origin' })
    expect((await answer(sameOrigin)).status).toBe(200)
  })

  it('never repeats anything from the file in its answer', async () => {
    const marked = 'Zebediah Quartermaine '.repeat(50)
    const response = await upload(marked)
    expect(await response.text()).not.toContain('Zebediah')
  })

  // Next.js cuts a request body off at `proxyClientMaxBodySize` before a
  // route sees it. Were that at or under the limit, an oversized file would
  // arrive cut to fit.
  it('is given more than the limit by the server, so that an oversized file can be told apart', async () => {
    const config = (await import('../../../../next.config')).default
    const passedOn = config.experimental?.proxyClientMaxBodySize
    expect(typeof passedOn).toBe('number')
    expect(passedOn as number).toBeGreaterThanOrEqual(RESTORE_MAX_BYTES + 1024 * 1024)
  })
})
