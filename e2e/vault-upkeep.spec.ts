/**
 * M3c runtime checklist, Part A: A-R5 and A-R6, through the real pages and
 * the real server.
 *
 * - A-R5: unlock with the recovery key, set a new passphrase with the
 *   recovery key and no current passphrase; the old passphrase fails, the
 *   new one unlocks, the recovery key still unlocks.
 * - A-R6: restore still works for a good backup; a 50 MB cross-site post to
 *   `/setup/restore` and to another route is refused, with the server's
 *   memory measured before and after; an upload cut off part-way leaves no
 *   file and no uncaught error in the log. Also: the restore route, which
 *   is outside the proxy, applies the Host and Origin guard and the
 *   security headers itself. And what the backup download does carry:
 *   the whole file, uncompressed, in chunks (Next.js takes the length the
 *   route gives off the answer; see the route's comment).
 *
 * Each part has its own server. Only the fake persona is typed in, and
 * nothing here contacts any other site.
 *
 * The memory of the server is read through Node's own inspector, which the
 * A-R6 server is started with on a loopback port (`--inspect`): that is the
 * only way to make it collect its garbage before it is measured, and so to
 * tell bytes it still holds from bytes it has only not yet thrown away.
 * Nothing about the app is changed by it.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  BASE_URL,
  HOST,
  M3C_EVIDENCE_DIR,
  PASSPHRASE,
  PERSONA,
  PORT,
  m3cEvidence,
  rawRequest,
  startApp,
  type AppServer,
} from './support/app'
import { completeOnboarding, sendRequest, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })

const NEW_PASSPHRASE = 'wombat lantern harbour 73'
const GENERIC_UNLOCK_ERROR = 'That did not unlock the vault. Check it and try again.'
const EQUIFAX = 'Equifax Australia Marketing Services'
const MB = 1024 * 1024
const INSPECTOR_PORT = 3919
const ORIGIN = `http://${HOST}:${PORT}`

function watch(context: BrowserContext, outside: string[]): void {
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
}

async function lock(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByRole('button', { name: 'Lock', exact: true }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/unlock$/, { timeout: 5000 })
  }).toPass()
}

/** On the unlock screen: tries one secret. */
async function tryUnlock(page: Page, secret: string, how: 'passphrase' | 'recovery key' = 'passphrase'): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Unlock' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const other = how === 'passphrase' ? 'Use your passphrase instead' : 'Use your recovery key instead'
  const toggle = page.getByRole('button', { name: other })
  if (await toggle.isVisible()) await toggle.click()
  await page.getByLabel(how === 'passphrase' ? 'Passphrase' : 'Recovery key', { exact: true }).fill(secret)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
}

async function expectUnlocked(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('button', { name: 'Lock', exact: true })).toBeVisible()
}

async function openSettings(page: Page): Promise<void> {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

test.describe('A-R5: a new passphrase from the recovery key', () => {
  let app: AppServer
  let context: BrowserContext
  let page: Page
  let recoveryKey = ''
  const outside: string[] = []

  test.beforeAll(async ({ browser }) => {
    app = await startApp({ label: 'vault-upkeep-passphrase', evidenceDir: M3C_EVIDENCE_DIR })
    context = await browser.newContext()
    watch(context, outside)
    page = await context.newPage()
    recoveryKey = await setUpVault(page)
    await completeOnboarding(page, 'minimal')
  })

  test.afterAll(async () => {
    await context?.close()
    await app?.stop()
  })

  test('A-R5: unlocked with the recovery key, Change passphrase asks for the recovery key and not the current passphrase; afterwards the old passphrase fails, the new one unlocks and the recovery key still unlocks', async () => {
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Change passphrase' }) })

    // In a session unlocked with the passphrase (here: just set up), the current passphrase is asked for.
    await openSettings(page)
    await expect(form.getByLabel('Current passphrase')).toBeVisible()
    await expect(form.getByLabel('Recovery key')).toHaveCount(0)
    await expect(page.getByTestId('old-backups-note')).toContainText('Changing the passphrase does not change old backups.')
    await expect(page.getByTestId('old-backups-note')).toContainText(
      'A backup you downloaded earlier still opens with the passphrase it was made under.'
    )
    await page.screenshot({ path: m3cEvidence('A-R5a-unlocked-with-passphrase-asks-current-passphrase.png'), fullPage: true })

    // The person has forgotten the passphrase: they get in with the recovery key.
    await lock(page)
    await tryUnlock(page, recoveryKey, 'recovery key')
    await expectUnlocked(page)

    // Change passphrase now asks for the recovery key again, and says why.
    await openSettings(page)
    await expect(form.getByLabel('Recovery key')).toBeVisible()
    await expect(form.getByLabel('Current passphrase')).toHaveCount(0)
    await expect(page.getByTestId('recovery-key-asked')).toContainText(
      'You unlocked with your recovery key, so the current passphrase is not asked for.'
    )
    await page.screenshot({ path: m3cEvidence('A-R5b-unlocked-with-recovery-key-asks-recovery-key.png'), fullPage: true })

    // Being unlocked is not enough: a wrong recovery key changes nothing.
    await form.getByLabel('Recovery key').fill('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA')
    await form.getByLabel('New passphrase', { exact: true }).fill(NEW_PASSPHRASE)
    await form.getByLabel('Type the new passphrase again').fill(NEW_PASSPHRASE)
    await form.getByRole('button', { name: 'Change passphrase' }).click()
    await expect(form.getByRole('alert')).toHaveText('That recovery key is not right. Nothing was changed.')
    await expect(page.getByTestId('passphrase-changed')).toBeHidden()

    // The right recovery key, and no current passphrase anywhere.
    await form.getByLabel('Recovery key').fill(recoveryKey)
    await form.getByLabel('New passphrase', { exact: true }).fill(NEW_PASSPHRASE)
    await form.getByLabel('Type the new passphrase again').fill(NEW_PASSPHRASE)
    await form.getByRole('button', { name: 'Change passphrase' }).click()
    await expect(page.getByTestId('passphrase-changed')).toContainText('Passphrase changed.')
    await page.screenshot({ path: m3cEvidence('A-R5c-passphrase-changed-with-recovery-key.png'), fullPage: true })

    // The old passphrase fails.
    await lock(page)
    await tryUnlock(page, PASSPHRASE)
    await expect(page.getByRole('alert').filter({ hasText: GENERIC_UNLOCK_ERROR })).toBeVisible()
    await expect(page).toHaveURL(/\/unlock/)
    await page.screenshot({ path: m3cEvidence('A-R5d-old-passphrase-fails.png') })

    // The new one unlocks, and the profile is there.
    await tryUnlock(page, NEW_PASSPHRASE)
    await expectUnlocked(page)
    await page.goto('/profile')
    await expect(page.getByRole('main')).toContainText(PERSONA.lastName)

    // The recovery key still unlocks.
    await lock(page)
    await tryUnlock(page, recoveryKey, 'recovery key')
    await expectUnlocked(page)
    await page.screenshot({ path: m3cEvidence('A-R5e-recovery-key-still-unlocks.png') })

    // Nothing that was typed is in the log, a cookie's name or value, or an address.
    const log = readFileSync(app.logPath, 'utf8')
    for (const secret of [recoveryKey, recoveryKey.replaceAll('-', ''), NEW_PASSPHRASE, PASSPHRASE]) {
      expect(log).not.toContain(secret)
    }
    for (const cookie of await context.cookies()) {
      expect(`${cookie.name}=${cookie.value}`).not.toMatch(/recovery|passphrase/i)
    }
    expect(outside).toEqual([])

    writeFileSync(
      m3cEvidence('A-R5-passphrase-from-recovery-key.log'),
      [
        'Unlocked with the passphrase: Settings → Change passphrase asks for "Current passphrase"; no recovery key box.',
        'Locked, then unlocked with the recovery key: Change passphrase asks for "Recovery key" ("You unlocked with your recovery key, so the current passphrase is not asked for. ..."); no current passphrase box.',
        'A wrong recovery key: "That recovery key is not right. Nothing was changed."',
        'The recovery key and a new passphrase twice: "Passphrase changed. ...".',
        'Locked. The old passphrase: "That did not unlock the vault. Check it and try again." The new passphrase: unlocked, the profile is there. Locked. The recovery key: unlocked.',
        'The server log holds neither passphrase and not the recovery key; no cookie names how the session was unlocked.',
        '',
      ].join('\n')
    )
  })
})

/** What `process.memoryUsage()` says inside the server, in megabytes. */
interface Memory {
  rss: number
  heapUsed: number
  external: number
  arrayBuffers: number
}

/** The few things this file needs of a WebSocket (Node has one built in). */
interface Socket {
  send(data: string): void
  close(): void
  addEventListener(type: 'open' | 'message', listener: (event: { data: string }) => void): void
}

/** A connection to the server's inspector, to collect its garbage and read its memory. */
async function inspect(): Promise<{ memory(collectFirst: boolean): Promise<Memory>; close(): void }> {
  const targets = (await (await fetch(`http://${HOST}:${INSPECTOR_PORT}/json/list`)).json()) as {
    webSocketDebuggerUrl: string
  }[]
  const Connect = (globalThis as unknown as { WebSocket: new (url: string) => Socket }).WebSocket
  const socket = new Connect(targets[0].webSocketDebuggerUrl)
  await new Promise<void>((resolve) => socket.addEventListener('open', () => resolve()))
  let next = 0
  const waiting = new Map<number, (result: unknown) => void>()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data) as { id?: number; result?: unknown }
    if (message.id !== undefined) {
      waiting.get(message.id)?.(message.result)
      waiting.delete(message.id)
    }
  })
  const call = (method: string, params: object = {}) =>
    new Promise<unknown>((resolve) => {
      next += 1
      waiting.set(next, resolve)
      socket.send(JSON.stringify({ id: next, method, params }))
    })
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  return {
    async memory(collectFirst) {
      if (collectFirst) {
        for (let round = 0; round < 2; round += 1) {
          await call('HeapProfiler.collectGarbage')
          await pause(300)
        }
      }
      const answer = (await call('Runtime.evaluate', {
        expression: 'JSON.stringify(process.memoryUsage())',
        returnByValue: true,
      })) as { result: { value: string } }
      const usage = JSON.parse(answer.result.value) as Record<string, number>
      const megabytes = (bytes: number) => Math.round((bytes / MB) * 10) / 10
      return {
        rss: megabytes(usage.rss),
        heapUsed: megabytes(usage.heapUsed),
        external: megabytes(usage.external),
        arrayBuffers: megabytes(usage.arrayBuffers),
      }
    },
    close: () => socket.close(),
  }
}

interface Posted {
  /** The answer, or `null` when the connection ended without one. */
  status: number | null
  /** Whether the answer carried the content security policy. */
  policy: boolean
  /** How many megabytes had been sent when the answer came, and in the end. */
  sentAtAnswer: number
  sent: number
}

/**
 * Posts `megabytes` of zeros with a declared length, as a browser would for
 * a form or a fetch from another site, and goes on sending after the
 * answer has come, the way a browser does.
 */
function postZeros(path: string, megabytes: number, headers: Record<string, string>, cutAfter?: number): Promise<Posted> {
  return new Promise((resolve) => {
    let sent = 0
    const result: Posted = { status: null, policy: false, sentAtAnswer: 0, sent: 0 }
    const req = httpRequest(
      {
        host: HOST,
        port: PORT,
        path,
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(megabytes * MB),
          ...headers,
        },
      },
      (res) => {
        result.status = res.statusCode ?? null
        result.policy = typeof res.headers['content-security-policy'] === 'string'
        result.sentAtAnswer = sent / MB
        res.resume()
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
        if (cutAfter !== undefined && sent >= cutAfter * MB) {
          req.destroy()
          return
        }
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

test.describe('A-R6: restore outside the proxy', () => {
  let app: AppServer
  let context: BrowserContext
  let page: Page
  let scratch: string
  let backupPath = ''
  const outside: string[] = []

  test.beforeAll(async ({ browser }) => {
    app = await startApp({
      label: 'vault-upkeep-restore',
      evidenceDir: M3C_EVIDENCE_DIR,
      env: { NODE_OPTIONS: `--inspect=${HOST}:${INSPECTOR_PORT}` },
    })
    context = await browser.newContext({ acceptDownloads: true })
    watch(context, outside)
    page = await context.newPage()
    scratch = mkdtempSync(join(tmpdir(), 'remove-me-e2e-vault-upkeep-'))
  })

  test.afterAll(async () => {
    await context?.close()
    await app?.stop()
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  })

  test('A-R6: six refused cross-site posts of 50 MB each, to the restore route and to an ordinary one: the server answers 403, keeps none of the bytes, and its memory is measured before and after', async () => {
    test.setTimeout(180_000)
    // Before any vault exists, which is when the restore route is of use, and
    // before anything else has made the server's memory move (setting a vault
    // up derives a key, which takes and gives back a few hundred megabytes).
    expect(readdirSync(app.dataDir)).toEqual([])
    const inspector = await inspect()
    const crossSite = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }
    const lines: string[] = [
      'Memory of the server process in MB, read inside it (process.memoryUsage()). "collected" means after the inspector made it collect its garbage twice.',
      'Each post: 50 MB of zeros with a declared length, Origin https://evil.example, Sec-Fetch-Site: cross-site. The client goes on sending after the 403 for as long as the connection takes it.',
      '',
    ]
    const measured: Record<string, { before: Memory; after: Memory; collected: Memory; posts: Posted[] }> = {}

    try {
      // Warm both routes up first, so that what is measured is the bodies and not the first use of the code.
      await postZeros('/setup/restore', 1, crossSite)
      await postZeros('/unlock', 1, crossSite)

      for (const path of ['/setup/restore', '/unlock']) {
        const before = await inspector.memory(true)
        const posts: Posted[] = []
        for (let count = 0; count < 6; count += 1) posts.push(await postZeros(path, 50, crossSite))
        const after = await inspector.memory(false)
        const collected = await inspector.memory(true)
        measured[path] = { before, after, collected, posts }

        for (const posted of posts) {
          expect(posted.status, path).toBe(403)
          expect(posted.policy, path).toBe(true)
        }
        expect(readdirSync(app.dataDir), path).toEqual([])
        lines.push(
          `${path}${path === '/unlock' ? ' (an ordinary route, under the proxy; refused in front of the framework since M4)' : ' (outside the proxy; refused in front of the framework since M4)'}:`,
          `  six posts answered ${posts.map((posted) => posted.status).join(', ')}; megabytes sent when each answer came: ${posts.map((posted) => posted.sentAtAnswer.toFixed(1)).join(', ')}; sent in the end: ${posts.map((posted) => posted.sent.toFixed(0)).join(', ')}`,
          `  before (collected):      rss ${before.rss}, heapUsed ${before.heapUsed}, external ${before.external}, arrayBuffers ${before.arrayBuffers}`,
          `  after six posts:         rss ${after.rss}, heapUsed ${after.heapUsed}, external ${after.external}, arrayBuffers ${after.arrayBuffers}`,
          `  after six posts, collected: rss ${collected.rss}, heapUsed ${collected.heapUsed}, external ${collected.external}, arrayBuffers ${collected.arrayBuffers}`,
          `  RSS grew by ${(after.rss - before.rss).toFixed(1)} MB over six posts (${((after.rss - before.rss) / 6).toFixed(1)} MB a post); still held once collected (heapUsed + external): ${(collected.heapUsed + collected.external - before.heapUsed - before.external).toFixed(1)} MB`,
          ''
        )
      }
    } finally {
      inspector.close()
      writeFileSync(m3cEvidence('A-R6-memory-refused-50MB-posts.log'), [...lines, ''].join('\n'))
    }

    const held = (m: { before: Memory; collected: Memory }) =>
      m.collected.heapUsed + m.collected.external - m.before.heapUsed - m.before.external
    const restore = measured['/setup/restore']
    const ordinary = measured['/unlock']

    // The restore route: nothing of 300 MB is held, and the process hardly grows.
    // (With the body copied by the proxy, as before M3c, it was about 55 MB a post.)
    expect(held(restore)).toBeLessThan(5)
    expect((restore.after.rss - restore.before.rss) / 6).toBeLessThan(8)

    // An ordinary route, since M4: the guard in front of the framework
    // answers before Next.js sees the request, so no body is read, none is
    // copied for the proxy (Next.js says "Request body exceeded" in the log
    // when it has cut such a copy off; it said it six times here before
    // M4), and the process does not grow. Before M4 its RSS rose by about
    // 20 MB a post (`e2e/front.spec.ts` measures it from outside, A-R1).
    const log = readFileSync(app.logPath, 'utf8')
    expect(log).not.toContain('Request body exceeded')
    expect(held(ordinary)).toBeLessThan(5)
    expect(ordinary.after.rss - ordinary.before.rss).toBeLessThan(8)
    for (const posted of [...restore.posts, ...ordinary.posts]) expect(posted.sent).toBeLessThan(10)
  })

  test('the backup download arrives whole and as it is, in chunks (the length the route names does not survive Next.js); then everything is deleted', async () => {
    await setUpVault(page)
    await completeOnboarding(page, 'minimal')
    await sendRequest(page, EQUIFAX, {}, 3)

    // As the browser asks for it (it accepts compressed answers): the whole file, as it is.
    // Not with its length: the brief asks for one, the route names one, and
    // Next.js removes `content-length` from every route handler's answer.
    // The chunked body's own end mark is what tells a whole download from a cut one.
    const direct = await page.request.get('/settings/backup')
    expect(direct.status()).toBe(200)
    const body = await direct.body()
    expect(direct.headers()['content-length']).toBeUndefined()
    expect(direct.headers()['transfer-encoding']).toBe('chunked')
    expect(direct.headers()['content-encoding']).toBeUndefined()
    expect(direct.headers()['cache-control']).toContain('no-transform')
    expect(body.subarray(0, 15).toString('latin1')).toBe('SQLite format 3')

    await openSettings(page)
    const download = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Download backup' }).click()
    backupPath = join(scratch, 'backup.db')
    await (await download).saveAs(backupPath)
    expect(readFileSync(backupPath).byteLength).toBe(body.byteLength)
    expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])

    await page.getByLabel('Type “delete everything” to confirm').fill('delete everything')
    await page.getByRole('button', { name: 'Delete everything' }).click()
    await expect(page).toHaveURL(/\/setup$/)
    expect(readdirSync(app.dataDir)).toEqual([])

    writeFileSync(
      m3cEvidence('A-R6-backup-download-length.log'),
      `GET /settings/backup: 200, transfer-encoding "${direct.headers()['transfer-encoding']}", content-length ${direct.headers()['content-length'] ?? 'absent'} (the body is ${body.byteLength} bytes), no content-encoding, cache-control "${direct.headers()['cache-control']}". The file saved by the browser is the same length. The route sets a content-length; Next.js 16.4 removes it from every route handler's answer (server/send-response.js), so the brief's "the backup download carries its length" is NOT met.\n`
    )
  })

  test('A-R6: the restore route, with no proxy in front of it, refuses a foreign Host, a foreign Origin and a cross-site post itself, with the security headers, and stores nothing', async () => {
    const backup = readFileSync(backupPath)
    const post = (headers: Record<string, string>) =>
      rawRequest(
        'POST',
        '/setup/restore',
        { 'content-type': 'application/octet-stream', 'content-length': String(backup.byteLength), ...headers },
        backup
      )

    const cases: [string, Record<string, string>][] = [
      ['a foreign Host', { host: 'evil.example' }],
      ['a foreign Host with a matching Origin (DNS rebinding)', { host: 'evil.example:3917', origin: 'http://evil.example:3917', 'sec-fetch-site': 'same-origin' }],
      ['a foreign Origin', { origin: 'https://evil.example' }],
      ['another port of this machine', { origin: `http://${HOST}:3847`, 'sec-fetch-site': 'same-site' }],
      ['a hidden Origin', { origin: 'null' }],
      ['a cross-site post', { 'sec-fetch-site': 'cross-site' }],
      ['a cross-site post that claims this origin', { origin: ORIGIN, 'sec-fetch-site': 'cross-site' }],
    ]
    const lines: string[] = []
    for (const [what, headers] of cases) {
      const response = await post(headers)
      expect(response.status, what).toBe(403)
      expect(response.body, what).toBe('Forbidden')
      expect(String(response.headers['content-security-policy']), what).toContain("frame-ancestors 'none'")
      expect(response.headers['x-content-type-options'], what).toBe('nosniff')
      expect(response.headers['referrer-policy'], what).toBe('no-referrer')
      expect(response.headers['cache-control'], what).toBe('no-store')
      expect(readdirSync(app.dataDir), what).toEqual([])
      lines.push(`POST /setup/restore with ${what}: 403 "Forbidden", with the content security policy, nosniff and no-referrer; the data directory is empty.`)
    }

    // Every other method is answered by the route too, with the same headers.
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const response = await rawRequest(method, '/setup/restore', {})
      expect(response.status, method).toBe(405)
      expect(String(response.headers['content-security-policy']), method).toContain("frame-ancestors 'none'")
      expect((await rawRequest(method, '/setup/restore', { host: 'evil.example' })).status, method).toBe(403)
    }
    lines.push('GET, PUT and DELETE /setup/restore: 405 with the same headers; 403 with a foreign Host.')

    // A page under the proxy still carries them, so nothing was lost by the exception.
    const setup = await rawRequest('GET', '/setup', {})
    expect(String(setup.headers['content-security-policy'])).toContain("frame-ancestors 'none'")
    expect((await rawRequest('GET', '/setup', { host: 'evil.example' })).status).toBe(403)

    writeFileSync(m3cEvidence('A-R6-restore-route-own-guard.log'), [...lines, ''].join('\n'))
  })

  test('A-R6: an upload cut off part-way leaves no file and no uncaught error in the log', async () => {
    const before = readFileSync(app.logPath, 'utf8').length
    // From this app's own page: 5 MB promised, the connection dropped after 2 MB.
    const cut = await postZeros('/setup/restore', 5, { origin: ORIGIN, 'sec-fetch-site': 'same-origin' }, 2)
    expect(cut.status).toBeNull()
    expect(cut.sent).toBeLessThan(5)

    // The server notices, removes its working file, and says so in one calm line.
    await expect
      .poll(() => readFileSync(app.logPath, 'utf8').slice(before))
      .toContain('remove-me: a restore upload broke off before the whole file had arrived. Nothing was restored.')
    expect(readdirSync(app.dataDir)).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 500))
    const added = readFileSync(app.logPath, 'utf8').slice(before)
    expect(added).not.toMatch(/uncaught|unhandled|ECONNRESET|\baborted\b|TypeError|\n\s+at /i)

    // And it still answers.
    expect((await rawRequest('GET', '/healthz', {})).status).toBe(200)

    writeFileSync(
      m3cEvidence('A-R6-upload-cut-off.log'),
      [
        'POST /setup/restore from this app\'s own origin, content-length 5 MB, connection dropped after 2 MB.',
        `What the server added to its log: ${JSON.stringify(added.trim())}`,
        'The data directory is empty afterwards (no working file), and /healthz answers 200.',
        '',
      ].join('\n')
    )
  })

  test('A-R6: restore still works for a good backup: the vault comes back locked and opens with its passphrase', async () => {
    await page.goto('/setup')
    await expect(page.getByRole('heading', { name: 'Restore from a backup file' })).toBeVisible()
    await page.getByLabel('Backup file', { exact: true }).setInputFiles(backupPath)
    const restore = page.getByRole('button', { name: 'Restore', exact: true })
    await expect(restore).toBeEnabled()
    await restore.click()
    await expect(page).toHaveURL(/\/unlock\?restored=1$/)
    await expect(page.getByTestId('restored-notice')).toContainText('The backup was restored.')
    expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])
    await page.screenshot({ path: m3cEvidence('A-R6a-restored-and-locked.png') })

    await tryUnlock(page, PASSPHRASE)
    await expectUnlocked(page)
    await page.goto('/requests')
    await expect(page.getByTestId('request-row')).toHaveCount(1)
    await expect(page.getByRole('main')).toContainText(EQUIFAX)
    await page.goto('/profile')
    await expect(page.getByRole('main')).toContainText(PERSONA.lastName)
    await page.screenshot({ path: m3cEvidence('A-R6b-restored-vault-unlocked.png'), fullPage: true })

    expect(outside).toEqual([])
    const log = readFileSync(app.logPath, 'utf8')
    for (const secret of [PERSONA.lastName, PERSONA.email, PASSPHRASE]) expect(log).not.toContain(secret)
  })
})
