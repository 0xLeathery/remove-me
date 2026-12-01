/**
 * M4 runtime checklist, A-R1 and A-R2: the guard in front of the framework
 * (`src/lib/security/front.ts`), through the server as `npm start` runs it.
 *
 * - A-R1: six refused 50 MB cross-site posts to `/unlock` and to
 *   `/dashboard` raise the server's resident memory by no more than a few
 *   megabytes (measured from outside the process, with `ps`, the way the
 *   M3c verifier measured the 90 to 120 MB this replaces); a 50 MB post to
 *   an ordinary address from the app's own origin is refused by the cap
 *   before it is read; a good restore still works.
 * - A-R2: `GET /dashboard/` and `GET //dashboard` with a foreign Host are
 *   refused with the security headers, not redirected; from the app's own
 *   origin the same addresses still reach the page.
 *
 * Every other spec is a check of A-R3: each starts its server through the
 * start script, so all of them run through the front.
 *
 * Only the fake persona is typed in, and nothing here contacts any other
 * site.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  BASE_URL,
  HOST,
  M4_EVIDENCE_DIR,
  PASSPHRASE,
  PERSONA,
  PORT,
  m4Evidence,
  rawRequest,
  startApp,
  type AppServer,
  type RawResponse,
} from './support/app'
import { completeOnboarding, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })

const MB = 1024 * 1024
const ORIGIN = `http://${HOST}:${PORT}`
const OWN = { origin: ORIGIN, 'sec-fetch-site': 'same-origin' }
const CROSS_SITE = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }

let app: AppServer
let context: BrowserContext
let page: Page
let scratch: string
const outside: string[] = []

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'front', evidenceDir: M4_EVIDENCE_DIR })
  context = await browser.newContext({ acceptDownloads: true })
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
  scratch = mkdtempSync(join(tmpdir(), 'remove-me-e2e-front-'))
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
})

/** The server's resident memory in megabytes, as the operating system reports it. */
function residentMemory(): number {
  const kilobytes = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(app.pid())]).toString().trim())
  return kilobytes / 1024
}

interface Posted {
  /** The answer, or `null` when the connection ended without one. */
  status: number | null
  body: string
  /** Whether the answer carried the content security policy, `nosniff` and `no-referrer`. */
  securityHeaders: boolean
  /** Megabytes handed to the connection when the answer came, and in the end. */
  sentAtAnswer: number
  sent: number
}

/**
 * Posts `megabytes` of zeros, with a declared length or (`declared: false`)
 * in chunks with none, and goes on sending after the answer has come for as
 * long as the connection takes it.
 */
function postZeros(path: string, megabytes: number, headers: Record<string, string>, declared = true): Promise<Posted> {
  return new Promise((resolve) => {
    let sent = 0
    const result: Posted = { status: null, body: '', securityHeaders: false, sentAtAnswer: 0, sent: 0 }
    const req = httpRequest(
      {
        host: HOST,
        port: PORT,
        path,
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          ...(declared ? { 'content-length': String(megabytes * MB) } : {}),
          ...headers,
        },
      },
      (res) => {
        result.status = res.statusCode ?? null
        result.securityHeaders =
          String(res.headers['content-security-policy']).includes("frame-ancestors 'none'") &&
          res.headers['x-content-type-options'] === 'nosniff' &&
          res.headers['referrer-policy'] === 'no-referrer'
        result.sentAtAnswer = sent / MB
        res.setEncoding('utf8')
        res.on('data', (chunk) => (result.body += chunk))
      }
    )
    req.on('error', () => {})
    req.on('close', () => {
      result.sent = sent / MB
      resolve(result)
    })
    const piece = Buffer.alloc(64 * 1024)
    const write = () => {
      while (sent < megabytes * MB) {
        if (req.destroyed) return
        sent += piece.byteLength
        if (!req.write(piece)) {
          req.once('drain', write)
          return
        }
      }
      req.end()
    }
    write()
  })
}

function expectSecurityHeaders(response: RawResponse, what: string): void {
  expect(String(response.headers['content-security-policy']), what).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/)
  expect(String(response.headers['content-security-policy']), what).toContain("frame-ancestors 'none'")
  expect(response.headers['x-content-type-options'], what).toBe('nosniff')
  expect(response.headers['referrer-policy'], what).toBe('no-referrer')
  expect(response.headers['x-powered-by'], what).toBeUndefined()
}

test('A-R1: six refused cross-site posts of 50 MB each, to /unlock and to /dashboard, raise the server\'s resident memory by no more than a few megabytes', async () => {
  test.setTimeout(180_000)
  // Before any vault exists: setting one up derives a key, which takes and
  // gives back a few hundred megabytes and would hide what is measured.
  expect(readdirSync(app.dataDir)).toEqual([])
  const lines: string[] = [
    'Resident memory (RSS) of the server process in MB, read from outside it with `ps -o rss=`, as the M3c verifier read it',
    '(.evidence/m3c/verifier/memory-refused-50MB-posts.log: /unlock +90.9 MB over six posts, +56.0 MB ten seconds later; /dashboard +120.1 MB, +85.4 MB).',
    'One server, started by scripts/start.mjs as `npm start` starts it, warmed with three small refused posts to each address.',
    'Each post: 50 MB of zeros with a declared length, Origin https://evil.example, Sec-Fetch-Site: cross-site. The client goes on sending after the answer for as long as the connection takes it.',
    '',
  ]

  for (const path of ['/unlock', '/dashboard']) {
    for (let count = 0; count < 3; count += 1) await postZeros(path, 1, CROSS_SITE)
  }
  await new Promise((resolve) => setTimeout(resolve, 1000))

  try {
    for (const path of ['/unlock', '/dashboard']) {
      const before = residentMemory()
      const posts: Posted[] = []
      const afterEach: number[] = []
      for (let count = 0; count < 6; count += 1) {
        posts.push(await postZeros(path, 50, CROSS_SITE))
        afterEach.push(residentMemory())
      }
      const after = residentMemory()
      await new Promise((resolve) => setTimeout(resolve, 10_000))
      const later = residentMemory()
      const signed = (megabytes: number) => `${megabytes >= 0 ? '+' : ''}${megabytes.toFixed(1)}`
      lines.push(
        `${path}: answers status/MB sent at the answer/MB sent in the end: ${posts.map((posted) => `${posted.status}/${posted.sentAtAnswer.toFixed(1)}/${posted.sent.toFixed(1)}`).join(', ')}; ` +
          `RSS before ${before.toFixed(1)} MB; after each ${afterEach.map((value) => value.toFixed(0)).join(', ')}; ` +
          `after six ${after.toFixed(1)} (${signed(after - before)} MB); 10 s later ${later.toFixed(1)} (${signed(later - before)} MB)`
      )

      for (const posted of posts) {
        expect(posted.status, path).toBe(403)
        expect(posted.body, path).toBe('Forbidden')
        expect(posted.securityHeaders, path).toBe(true)
        // Refused before it was read: the connection took a megabyte or two into its buffers and no more.
        expect(posted.sent, path).toBeLessThan(10)
      }
      // "No more than a few megabytes", for 300 MB posted.
      expect(after - before, path).toBeLessThan(8)
      expect(later - before, path).toBeLessThan(8)
    }
  } finally {
    writeFileSync(m4Evidence('A-R1-memory-refused-50MB-posts.log'), [...lines, ''].join('\n'))
  }

  // Next.js never saw them: it says "Request body exceeded" when it has copied a body for the proxy.
  expect(readFileSync(app.logPath, 'utf8')).not.toContain('Request body exceeded')
  expect(readdirSync(app.dataDir)).toEqual([])
  expect((await rawRequest('GET', '/healthz', {})).status).toBe(200)
})

test('A-R1: a 50 MB post to an ordinary address from the app\'s own origin is refused by the cap before it is read, with or without a declared length', async () => {
  const lines: string[] = []
  const before = residentMemory()

  for (const path of ['/dashboard', '/unlock', '/setup', '/vault/activity']) {
    const posted = await postZeros(path, 50, OWN)
    expect(posted.status, path).toBe(413)
    expect(posted.body, path).toBe('Content Too Large')
    expect(posted.securityHeaders, path).toBe(true)
    expect(posted.sent, path).toBeLessThan(10)
    lines.push(`POST ${path}, this app's own origin, content-length 50 MB: 413 "${posted.body}" with the security headers; ${posted.sent.toFixed(1)} MB had been handed to the connection when it ended.`)
  }

  // One byte over the cap is refused; a megabyte exactly is passed to the app (which has no use for it).
  const over = await rawRequest('POST', '/unlock', { ...OWN, 'content-length': String(MB + 1) }, Buffer.alloc(0)).catch(() => null)
  expect(over?.status).toBe(413)
  const within = await postZeros('/unlock', 1, OWN)
  expect(within.status).not.toBe(413)
  lines.push(`POST /unlock with content-length 1 MB + 1 byte: 413. With exactly 1 MB: passed to the app (it answered ${within.status}).`)

  // No length given: counted as it arrives and stopped at the cap.
  const unsized = await postZeros('/unlock', 50, OWN, false)
  expect(unsized.status).toBe(413)
  expect(unsized.securityHeaders).toBe(true)
  expect(unsized.sent).toBeLessThan(10)
  lines.push(`POST /unlock in chunks with no length, 50 MB offered: 413 with the security headers; ${unsized.sent.toFixed(1)} MB had been handed to the connection when it ended.`)

  // The restore address has its own cap, and answers in its own words.
  const restore = await postZeros('/setup/restore', 51, OWN)
  expect(restore.status).toBe(413)
  expect(JSON.parse(restore.body)).toEqual({
    ok: false,
    error: 'That file is larger than 50 MB, which no backup of this app is. Nothing was restored.',
  })
  expect(restore.sent).toBeLessThan(10)
  lines.push(`POST /setup/restore with content-length 51 MB: 413 ${restore.body}; ${restore.sent.toFixed(1)} MB handed over.`)

  const after = residentMemory()
  expect(after - before).toBeLessThan(8)
  lines.push(`RSS before these posts ${before.toFixed(1)} MB, after ${after.toFixed(1)} MB.`)

  expect(readdirSync(app.dataDir)).toEqual([])
  expect((await rawRequest('GET', '/healthz', {})).status).toBe(200)
  const log = readFileSync(app.logPath, 'utf8')
  expect(log).not.toContain('Request body exceeded')
  expect(log).not.toMatch(/uncaught|unhandled|TypeError|\n\s+at /i)
  writeFileSync(m4Evidence('A-R1-own-origin-posts-over-the-cap.log'), [...lines, ''].join('\n'))
})

test('A-R2: a trailing slash or a doubled slash with a foreign Host is refused with the security headers, not redirected', async () => {
  const lines: string[] = []
  for (const path of ['/dashboard/', '//dashboard', '/dashboard//', '/\\dashboard', '/setup/', '//setup/restore/']) {
    for (const host of ['evil.example', `evil.example:${PORT}`]) {
      const response = await rawRequest('GET', path, { host })
      const what = `GET ${path} with Host ${host}`
      expect(response.status, what).toBe(403)
      expect(response.body, what).toBe('Forbidden')
      expect(response.headers.location, what).toBeUndefined()
      expect(response.headers['cache-control'], what).toBe('no-store')
      expectSecurityHeaders(response, what)
      lines.push(`${what}: 403 "Forbidden", no Location, with the content security policy, nosniff and no-referrer.`)
    }
  }

  // From the app's own origin the front redirects them itself, with the headers.
  for (const [path, location] of [
    ['/dashboard/', '/dashboard'],
    ['//dashboard', '/dashboard'],
    ['/dashboard/?tab=1', '/dashboard?tab=1'],
    ['/setup/', '/setup'],
  ]) {
    const response = await rawRequest('GET', path, {})
    const what = `GET ${path} with this app's own Host`
    expect(response.status, what).toBe(308)
    expect(response.headers.location, what).toBe(location)
    expect(response.headers['cache-control'], what).toBe('no-store')
    expectSecurityHeaders(response, what)
    lines.push(`${what}: 308 to ${location}, with the same headers.`)
  }
  // A doubled slash can never send a browser to another site.
  const elsewhere = await rawRequest('GET', '//evil.example/', {})
  expect(elsewhere.status).toBe(308)
  expect(elsewhere.headers.location).toBe('/evil.example')

  // Other things only the front answers.
  const upgrade = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' }
  const foreignUpgrade = await rawRequest('GET', '/dashboard', { host: 'evil.example', ...upgrade })
  expect(foreignUpgrade.status).toBe(403)
  expectSecurityHeaders(foreignUpgrade, 'an upgrade with a foreign Host')
  const ownUpgrade = await rawRequest('GET', '/dashboard', upgrade)
  expect(ownUpgrade.status).toBe(400)
  expectSecurityHeaders(ownUpgrade, 'an upgrade from this origin')
  const absolute = await rawRequest('GET', 'http://evil.example/dashboard', {})
  expect(absolute.status).toBe(400)
  expectSecurityHeaders(absolute, 'a request for another site\'s address')
  lines.push(
    'A request to change protocol (Upgrade: websocket): 403 with a foreign Host, 400 from this origin; the production app has no WebSockets.',
    'A request line that names another site (GET http://evil.example/dashboard): 400.'
  )

  writeFileSync(m4Evidence('A-R2-foreign-host-refused-not-redirected.log'), [...lines, ''].join('\n'))
})

test('A-R2 and A-R1: from the app\'s own origin the same addresses reach the page; a backup comes down whole and a good restore still works', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'minimal')

  // A-R2, in the browser.
  await page.goto('/dashboard/')
  await expect(page).toHaveURL(`${BASE_URL}/dashboard`)
  await expect(page.getByRole('button', { name: 'Lock', exact: true })).toBeVisible()
  await page.goto(`${BASE_URL}//dashboard`)
  await expect(page).toHaveURL(`${BASE_URL}/dashboard`)
  await expect(page.getByRole('button', { name: 'Lock', exact: true })).toBeVisible()
  await page.goto('/profile/')
  await expect(page).toHaveURL(`${BASE_URL}/profile`)
  await expect(page.getByRole('main')).toContainText(PERSONA.lastName)
  await page.screenshot({ path: m4Evidence('A-R2-own-origin-trailing-slash-reaches-the-page.png'), fullPage: true })

  // The session cookie came through the front as the app set it.
  const cookie = (await context.cookies()).find((one) => one.name === 'rm_session')
  expect(cookie?.httpOnly).toBe(true)
  expect(cookie?.sameSite).toBe('Strict')

  // A-R1: the backup download is a stream through the front; it must arrive whole.
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download backup' }).click()
  const backupPath = join(scratch, 'backup.db')
  await (await download).saveAs(backupPath)
  const backup = readFileSync(backupPath)
  expect(backup.subarray(0, 15).toString('latin1')).toBe('SQLite format 3')

  await page.getByLabel('Type “delete everything” to confirm').fill('delete everything')
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await expect(page).toHaveURL(/\/setup$/)
  expect(readdirSync(app.dataDir)).toEqual([])

  // The restore checks the file's size against its own header and runs the
  // database's integrity check: a download or an upload that the front had
  // cut, padded or reordered would be refused here.
  await expect(page.getByRole('heading', { name: 'Restore from a backup file' })).toBeVisible()
  await page.getByLabel('Backup file', { exact: true }).setInputFiles(backupPath)
  const restore = page.getByRole('button', { name: 'Restore', exact: true })
  await expect(restore).toBeEnabled()
  await restore.click()
  await expect(page).toHaveURL(/\/unlock\?restored=1$/)
  await expect(page.getByTestId('restored-notice')).toContainText('The backup was restored.')
  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])
  await page.screenshot({ path: m4Evidence('A-R1-restored-and-locked.png') })

  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goto('/profile')
  await expect(page.getByRole('main')).toContainText(PERSONA.lastName)
  await page.screenshot({ path: m4Evidence('A-R1-restored-vault-unlocked.png'), fullPage: true })

  expect(outside).toEqual([])
  const log = readFileSync(app.logPath, 'utf8')
  for (const secret of [PERSONA.lastName, PERSONA.email, PASSPHRASE]) expect(log).not.toContain(secret)
  writeFileSync(
    m4Evidence('A-R1-good-restore.log'),
    [
      `Through the front: a vault was set up, its backup downloaded (${backup.byteLength} bytes, a stream), everything deleted, and the file restored on /setup.`,
      'The restore accepted it (it checks the size against the file\'s own header and runs the integrity check), the vault came back locked and opened with its passphrase, and the profile was there.',
      '',
    ].join('\n')
  )
})
