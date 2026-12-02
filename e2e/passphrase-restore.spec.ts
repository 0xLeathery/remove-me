/**
 * M3 runtime checklist, Part B: B-R1 to B-R4, through the real pages.
 *
 * Changing the passphrase, making a new recovery key, backup → delete
 * everything → restore, and the batch of small fixes (an invisible-only
 * letter, the limits on the prepare screen, phone numbers on the guided
 * form, `/healthz`).
 *
 * One server with the registry as shipped. Only the fake persona is typed
 * in. Nothing here contacts a broker, the regulator or any other site, and
 * the last test fails if the browser asked for anything outside the app.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  BASE_URL,
  HOST,
  M3_EVIDENCE_DIR,
  PASSPHRASE,
  PERSONA,
  PORT,
  m3Evidence,
  m3FixEvidence,
  m4Evidence,
  rawRequest,
  startApp,
  type AppServer,
} from './support/app'
import {
  completeOnboarding,
  openPrepareForm,
  prepareComplaint,
  prepareRequest,
  recordReply,
  sendComplaint,
  sendRequest,
  setUpVault,
  type SentRequest,
} from './support/flows'

test.describe.configure({ mode: 'serial' })

const EQUIFAX = 'Equifax Australia Marketing Services'
const QUANTIUM = 'Quantium'
const COTALITY = 'Cotality Australia (formerly CoreLogic)'
const EXPERIAN = 'Experian Australia'
const EXPERIAN_LIMIT = 'This opt-out covers marketing data only.'

const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const ADDRESS_LINE = '12 Banksia Street, Paddington QLD 4064, Australia'
const MOBILE_INTERNATIONAL = '+61 491 570 156'
const ACK_NOTE = 'An automatic reply: the wombat team has my request.'

const NEW_PASSPHRASE = 'wombat lantern harbour 73'
const WRONG_PASSPHRASE = 'echidna paddock quartz 19'
const RECOVERY_KEY_PATTERN = /^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/
const GENERIC_UNLOCK_ERROR = 'That did not unlock the vault. Check it and try again.'
const NOTHING_RESTORED = 'Nothing was restored.'
const FIFTY_MB = 50 * 1024 * 1024

let app: AppServer
let context: BrowserContext
let page: Page
let scratch: string
/** Every address the browser asked for outside the app. Must stay empty. */
const outside: string[] = []

/** The recovery key of setup, then each one made in Settings. */
const keys: string[] = []
const made: Record<'overdue' | 'answered', SentRequest> = {} as never
let formDraftUrl = ''
let backupPath = ''

function dbFile(): string {
  return join(app.dataDir, 'remove-me.db')
}

function query<T>(sql: string, file: string = dbFile()): T[] {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

/** True when `needle` is in `haystack` as UTF-8 or UTF-16 (either byte order). */
function holdsText(haystack: Buffer, needle: string): boolean {
  const utf16le = Buffer.from(needle, 'utf16le')
  const utf16be = Buffer.from(utf16le).swap16()
  return haystack.includes(Buffer.from(needle, 'utf8')) || haystack.includes(utf16le) || haystack.includes(utf16be)
}

/** Everything the server has kept: each file in the data directory, and its own log. */
function everythingKept(): Buffer {
  return Buffer.concat([
    ...readdirSync(app.dataDir).map((name) => readFileSync(join(app.dataDir, name))),
    readFileSync(app.logPath),
  ])
}

const wraps = () =>
  query<{ salt: string; wrapped_dek: string; recovery_wrapped_dek: string }>(
    'SELECT salt, wrapped_dek, recovery_wrapped_dek FROM vault_meta'
  )[0]

const main = () => page.getByRole('main')
const warning = () => page.getByTestId('recovery-key-warning')

async function openSettings(): Promise<void> {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  // The forms are handled by the page's scripts once they have loaded.
  await page.waitForLoadState('networkidle')
}

async function lock(): Promise<void> {
  await expect(async () => {
    await page.getByRole('button', { name: 'Lock', exact: true }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/unlock$/, { timeout: 5000 })
  }).toPass()
}

/** On the unlock screen: tries one secret. */
async function tryUnlock(secret: string, how: 'passphrase' | 'recovery key' = 'passphrase'): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Unlock' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const other = how === 'passphrase' ? 'Use your passphrase instead' : 'Use your recovery key instead'
  const toggle = page.getByRole('button', { name: other })
  if (await toggle.isVisible()) await toggle.click()
  await page.getByLabel(how === 'passphrase' ? 'Passphrase' : 'Recovery key', { exact: true }).fill(secret)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
}

async function expectRefused(): Promise<void> {
  await expect(page.getByRole('alert').filter({ hasText: GENERIC_UNLOCK_ERROR })).toBeVisible()
  await expect(page).toHaveURL(/\/unlock/)
}

async function expectUnlocked(): Promise<void> {
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('button', { name: 'Lock', exact: true })).toBeVisible()
}

/** What the four pages that hold the vault's content say, to compare before and after. */
async function everyPage(): Promise<Record<string, string>> {
  const pages: Record<string, string> = {
    profile: '/profile',
    requests: '/requests',
    'request with a reply': new URL(made.answered.url).pathname,
    'overdue request': new URL(made.overdue.url).pathname,
    complaint: `${new URL(made.overdue.url).pathname}/complaint`,
  }
  const text: Record<string, string> = {}
  for (const [name, path] of Object.entries(pages)) {
    await page.goto(path)
    await expect(main()).toBeVisible()
    await page.waitForLoadState('networkidle')
    text[name] = await main().innerText()
  }
  return text
}

/** Chooses a file on the first screen and presses Restore. */
async function restoreFile(path: string): Promise<void> {
  await page.goto('/setup')
  await expect(page.getByRole('heading', { name: 'Restore from a backup file' })).toBeVisible()
  await page.getByLabel('Backup file', { exact: true }).setInputFiles(path)
  const restore = page.getByRole('button', { name: 'Restore', exact: true })
  await expect(restore).toBeEnabled()
  await restore.click()
}

/** Posts bytes to the restore address with chosen headers, as something other than this app's page would. */
function postRestore(body: Buffer, headers: Record<string, string>) {
  return rawRequest(
    'POST',
    '/setup/restore',
    { 'content-type': 'application/octet-stream', 'content-length': String(body.byteLength), ...headers },
    body
  )
}

/** An upload that does not say how long it is: `megabytes` of zeros, sent in pieces. */
function postRestoreUnsized(megabytes: number): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: HOST,
        port: PORT,
        path: '/setup/restore',
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        timeout: 30_000,
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
      }
    )
    req.on('timeout', () => req.destroy(new Error('The upload timed out')))
    req.on('error', reject)
    const piece = Buffer.alloc(1024 * 1024)
    for (let sent = 0; sent < megabytes; sent += 1) req.write(piece)
    req.end()
  })
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'passphrase-restore', evidenceDir: M3_EVIDENCE_DIR })
  context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true })
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
  scratch = mkdtempSync(join(tmpdir(), 'remove-me-e2e-part-b-'))
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
})

test('a vault with a full profile, a request with a reply, an overdue request with its complaint sent, and a form draft', async () => {
  keys.push(await setUpVault(page))
  expect(keys[0]).toMatch(RECOVERY_KEY_PATTERN)
  await completeOnboarding(page, 'full')
  // Confirmed at setup: no warning anywhere.
  await expect(warning()).toHaveCount(0)

  made.overdue = await sendRequest(page, EQUIFAX, { kind: /^Give access/, disclose: [ADDRESS_LINE] }, 31)
  await page.goto(made.overdue.url)
  await prepareComplaint(page, EQUIFAX)
  await sendComplaint(page, 0)

  made.answered = await sendRequest(page, QUANTIUM, {}, 5)
  await page.goto(made.answered.url)
  await recordReply(page, 'They acknowledged it', { daysAgo: 3, note: ACK_NOTE })

  formDraftUrl = await prepareRequest(page, EXPERIAN, { disclose: [MOBILE_INTERNATIONAL] })
})

test('B-R1: change passphrase: a wrong current one is refused; afterwards the old one fails, the new one and the recovery key unlock, and the data is intact', async () => {
  const before = wraps()
  const pagesBefore = await everyPage()

  await openSettings()
  const current = page.getByLabel('Current passphrase')
  const next = page.getByLabel('New passphrase', { exact: true })
  const again = page.getByLabel('Type the new passphrase again')
  const change = page.getByRole('button', { name: 'Change passphrase' })

  // A wrong current passphrase: refused, and nothing in the vault's key record moves.
  await current.fill(WRONG_PASSPHRASE)
  await next.fill(NEW_PASSPHRASE)
  await again.fill(NEW_PASSPHRASE)
  await change.click()
  await expect(page.getByRole('alert').filter({ hasText: 'The current passphrase is not right. Nothing was changed.' })).toBeVisible()
  expect(wraps()).toEqual(before)
  await page.screenshot({ path: m3Evidence('B-R1a-wrong-current-passphrase-refused.png'), fullPage: true })

  // The rules of setup apply to the new one.
  await current.fill(PASSPHRASE)
  await next.fill('elevenchars')
  await again.fill('elevenchars')
  await change.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Use at least 12 characters.' })).toBeVisible()
  await current.fill(PASSPHRASE)
  await next.fill(NEW_PASSPHRASE)
  await again.fill(`${NEW_PASSPHRASE}!`)
  await change.click()
  await expect(page.getByRole('alert').filter({ hasText: 'The two passphrases do not match.' })).toBeVisible()
  expect(wraps()).toEqual(before)

  // Changed.
  await current.fill(PASSPHRASE)
  await next.fill(NEW_PASSPHRASE)
  await again.fill(NEW_PASSPHRASE)
  await change.click()
  await expect(page.getByTestId('passphrase-changed')).toContainText('Passphrase changed.')
  await page.screenshot({ path: m3Evidence('B-R1b-passphrase-changed.png'), fullPage: true })

  // Only the passphrase's copy of the key was replaced; the recovery key's copy and the salt are as they were.
  const after = wraps()
  expect(after.wrapped_dek).not.toBe(before.wrapped_dek)
  expect(after.recovery_wrapped_dek).toBe(before.recovery_wrapped_dek)
  expect(after.salt).toBe(before.salt)

  // The session stays unlocked: the next page opens without unlocking.
  await page.goto('/profile')
  await expect(page.getByTestId('profile-name')).toHaveText(FULL_NAME)

  // The old passphrase fails.
  await lock()
  await tryUnlock(PASSPHRASE)
  await expectRefused()
  await page.screenshot({ path: m3Evidence('B-R1c-old-passphrase-fails.png') })

  // The new one unlocks, and everything reads as before.
  await tryUnlock(NEW_PASSPHRASE)
  await expectUnlocked()
  expect(await everyPage()).toEqual(pagesBefore)
  await page.goto('/requests')
  await page.screenshot({ path: m3Evidence('B-R1d-new-passphrase-unlocks-data-intact.png'), fullPage: true })

  // The recovery key still unlocks, after a restart too.
  await app.restart()
  await page.goto('/')
  await tryUnlock(keys[0], 'recovery key')
  await expectUnlocked()
  expect(await everyPage()).toEqual(pagesBefore)
  await page.goto('/profile')
  await page.screenshot({ path: m3Evidence('B-R1e-recovery-key-still-unlocks.png'), fullPage: true })

  // No passphrase reached the database file or the server's log.
  const kept = everythingKept()
  for (const secret of [PASSPHRASE, NEW_PASSPHRASE, WRONG_PASSPHRASE]) expect(holdsText(kept, secret), secret).toBe(false)

  writeFileSync(
    m3Evidence('B-R1-change-passphrase.log'),
    [
      'Settings → Change passphrase, with a wrong current passphrase: "The current passphrase is not right. Nothing was changed."; vault_meta unchanged.',
      'A new passphrase of 11 characters: "Use at least 12 characters."; two that differ: "The two passphrases do not match."; vault_meta unchanged.',
      'With the right one: "Passphrase changed." vault_meta.wrapped_dek replaced; recovery_wrapped_dek and salt byte for byte as before.',
      '/profile opened straight afterwards without unlocking (the session stayed unlocked).',
      `Lock → the old passphrase: "${GENERIC_UNLOCK_ERROR}"; the new passphrase unlocks.`,
      'Restart → the recovery key from setup unlocks.',
      'After each unlock the text of the profile, the requests list, both requests and the complaint equals the text before the change.',
      'No passphrase (old, new or the wrong one) is in the data directory or the server log.',
      '',
    ].join('\n')
  )
})

test('B-R2: new recovery key: shown once, the old key fails, the new one unlocks; the "not saved" warning stays until a key is confirmed', async () => {
  const before = wraps()
  await openSettings()
  const passphrase = page.getByLabel('Passphrase', { exact: true })
  const make = page.getByRole('button', { name: 'Make a new recovery key' })

  // It asks for the passphrase, and the old one no longer counts.
  await passphrase.fill(PASSPHRASE)
  await make.click()
  await expect(page.getByRole('alert').filter({ hasText: 'That passphrase is not right. Nothing was changed.' })).toBeVisible()
  expect(wraps()).toEqual(before)
  await expect(page.getByTestId('recovery-key')).toHaveCount(0)

  // A new key, shown with the same "I have saved it" step as setup.
  await passphrase.fill(NEW_PASSPHRASE)
  await make.click()
  const shown = page.getByTestId('recovery-key')
  await expect(shown).toBeVisible()
  keys.push((await shown.innerText()).trim())
  expect(keys[1]).toMatch(RECOVERY_KEY_PATTERN)
  expect(keys[1]).not.toBe(keys[0])
  const done = page.getByRole('button', { name: 'Done' })
  await expect(done).toBeDisabled()
  await expect(page.getByText('The old one no longer works.')).toBeVisible()
  // Until it is confirmed, the app says so on every screen.
  await expect(warning()).toContainText('Your recovery key was not saved.')
  await page.screenshot({ path: m3Evidence('B-R2a-new-recovery-key-shown-once.png'), fullPage: true })

  // Only the recovery key's copy of the key was replaced.
  const after = wraps()
  expect(after.recovery_wrapped_dek).not.toBe(before.recovery_wrapped_dek)
  expect(after.wrapped_dek).toBe(before.wrapped_dek)
  expect(after.salt).toBe(before.salt)

  // Left without confirming, and the server restarted: the key is not shown again...
  await app.restart()
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/unlock$/)

  // ...the old key fails...
  await tryUnlock(keys[0], 'recovery key')
  await expectRefused()
  await page.screenshot({ path: m3Evidence('B-R2b-old-recovery-key-fails.png') })

  // ...the new one unlocks...
  await tryUnlock(keys[1], 'recovery key')
  await expectUnlocked()

  // ...and the warning from setup is there after the restart, on every screen, with a way out.
  for (const path of ['/dashboard', '/requests', '/profile', '/settings']) {
    await page.goto(path)
    await expect(warning(), path).toContainText('Your recovery key was not saved.')
    expect(await page.content(), path).not.toContain(keys[1])
  }
  await expect(page.getByTestId('recovery-key-unconfirmed')).toBeVisible()
  await expect(page.getByTestId('recovery-key')).toHaveCount(0)
  await page.screenshot({ path: m3Evidence('B-R2c-not-saved-warning-after-restart.png'), fullPage: true })

  // Replacing the key and confirming the new one ends the warning.
  await page.goto('/dashboard')
  await warning().getByRole('link', { name: 'Make a new recovery key' }).click()
  await expect(page).toHaveURL(/\/settings#recovery-key$/)
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Passphrase', { exact: true }).fill(NEW_PASSPHRASE)
  await page.getByRole('button', { name: 'Make a new recovery key' }).click()
  await expect(page.getByTestId('recovery-key')).toBeVisible()
  keys.push((await page.getByTestId('recovery-key').innerText()).trim())
  expect(keys[2]).toMatch(RECOVERY_KEY_PATTERN)
  expect(new Set(keys).size).toBe(3)
  await page.getByLabel('I have saved my recovery key').check()
  await page.getByRole('button', { name: 'Done' }).click()

  // Shown once: after "Done" it is nowhere on the page, and the warning has gone.
  await expect(page.getByTestId('recovery-key')).toHaveCount(0)
  await expect(warning()).toHaveCount(0)
  await expect(page.getByTestId('recovery-key-unconfirmed')).toHaveCount(0)
  expect(await page.content()).not.toContain(keys[2])
  await page.reload()
  expect(await page.content()).not.toContain(keys[2])
  await page.screenshot({ path: m3Evidence('B-R2d-confirmed-key-not-shown-again.png'), fullPage: true })
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)

  // Both earlier keys fail; the newest unlocks; the passphrase still does.
  await lock()
  for (const old of [keys[0], keys[1]]) {
    await tryUnlock(old, 'recovery key')
    await expectRefused()
  }
  await page.screenshot({ path: m3Evidence('B-R2e-replaced-key-fails.png') })
  await tryUnlock(keys[2], 'recovery key')
  await expectUnlocked()
  await expect(warning()).toHaveCount(0)
  await page.goto('/profile')
  await expect(page.getByTestId('profile-name')).toHaveText(FULL_NAME)
  await page.screenshot({ path: m3Evidence('B-R2f-new-recovery-key-unlocks.png'), fullPage: true })
  await lock()
  await tryUnlock(NEW_PASSPHRASE)
  await expectUnlocked()

  // No recovery key was stored or logged in the clear.
  const kept = everythingKept()
  for (const key of keys) {
    expect(holdsText(kept, key), 'a recovery key in the data directory or the log').toBe(false)
    expect(holdsText(kept, key.replace(/-/g, '')), 'a recovery key without its hyphens').toBe(false)
  }

  writeFileSync(
    m3Evidence('B-R2-new-recovery-key.log'),
    [
      'Settings → Make a new recovery key, with the passphrase that was replaced in B-R1: "That passphrase is not right. Nothing was changed."; vault_meta unchanged.',
      'With the current passphrase: a new key is shown, different from the key of setup, with "I have saved my recovery key" and "Done" (off until ticked).',
      'vault_meta.recovery_wrapped_dek replaced; wrapped_dek and salt byte for byte as before.',
      'The page was left without confirming and the server restarted: the key from setup no longer unlocks; the new key unlocks.',
      'After that restart every screen (/dashboard, /requests, /profile, /settings) carries "Your recovery key was not saved." and the key itself is on none of them.',
      'From the warning: "Make a new recovery key" → a third key, ticked and confirmed with "Done". The key is then nowhere on the page, after a reload either, and the warning has gone.',
      'Lock → the first and the second key are both refused; the third unlocks; the passphrase still unlocks.',
      'None of the three keys, with or without hyphens, is in the data directory or the server log. Browser storage is empty.',
      '',
    ].join('\n')
  )
})

test('B-R3: download backup → delete everything → restore on /setup → unlock: everything is there; bad files are refused with a reason and nothing is written; no restore over a vault', async () => {
  const pagesBefore = await everyPage()
  for (const [name, text] of Object.entries(pagesBefore)) expect(text.length, name).toBeGreaterThan(50)
  expect(pagesBefore.profile).toContain(FULL_NAME)
  expect(pagesBefore['request with a reply']).toContain(ACK_NOTE)
  expect(pagesBefore.complaint).toContain('I am writing to make a privacy complaint')
  const rowsBefore = {
    requests: query('SELECT id, status, ref_token, sent_at, due_at, complaint_sent_at, complaint_due_at FROM requests ORDER BY id'),
    events: query('SELECT id, request_id, type, occurred_at FROM request_events ORDER BY id'),
    identifiers: query<{ n: number }>('SELECT count(*) AS n FROM identifiers')[0].n,
  }
  expect(rowsBefore.requests).toHaveLength(3)

  // Download the backup.
  await openSettings()
  await expect(page.getByTestId('restore-help')).toContainText('A backup is never restored over an existing vault.')
  await expect(page.getByTestId('restore-help')).toContainText('use “Delete everything” below first')
  await page.screenshot({ path: m3Evidence('B-R3a-settings-backup-and-restore-help.png'), fullPage: true })
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download backup' }).click()
  const file = await download
  backupPath = join(scratch, 'backup.db')
  await file.saveAs(backupPath)
  const backup = readFileSync(backupPath)
  expect(backup.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\u0000')
  expect(query('PRAGMA integrity_check', backupPath)).toEqual([{ integrity_check: 'ok' }])
  // The download left no working file behind.
  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])

  // The other files to try.
  const textFile = join(scratch, 'notes.txt')
  writeFileSync(textFile, 'These are notes, not a backup.\n'.repeat(40))
  const otherDb = join(scratch, 'other.db')
  const other = new DatabaseSync(otherDb)
  other.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES ('hello')")
  other.close()
  const tooBig = join(scratch, 'too-big.db')
  writeFileSync(tooBig, Buffer.alloc(FIFTY_MB + 1))
  // The backup itself with its last byte lost, with its last page lost, and with one byte added.
  const cutByte = join(scratch, 'backup-cut-1-byte.db')
  writeFileSync(cutByte, backup.subarray(0, backup.byteLength - 1))
  const cutPage = join(scratch, 'backup-cut-1-page.db')
  writeFileSync(cutPage, backup.subarray(0, backup.byteLength - 4096))
  const padded = join(scratch, 'backup-plus-1-byte.db')
  writeFileSync(padded, Buffer.concat([backup, Buffer.from([0])]))
  // The backup with key settings that ask for far more work per unlock attempt than this
  // build's own (M4, A4 item 8): N = 2^20, r = 16, p = 4, about 2 GB for every try.
  const costly = join(scratch, 'backup-costly-key-settings.db')
  writeFileSync(costly, backup)
  const costlyDb = new DatabaseSync(costly)
  const ownParams = String(costlyDb.prepare('SELECT kdf_params FROM vault_meta').get()?.kdf_params)
  costlyDb
    .prepare('UPDATE vault_meta SET kdf_params = ?')
    .run(JSON.stringify({ ...JSON.parse(ownParams), N: 2 ** 20, r: 16, p: 4 }))
  costlyDb.close()

  // While a vault exists: no restore. The first screen does not offer it, and the address refuses it.
  const vaultBefore = readFileSync(dbFile())
  await page.goto('/setup')
  await expect(page.getByRole('heading', { name: 'Already set up' })).toBeVisible()
  await expect(page.getByLabel('Backup file', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0)
  const overVault = await page.request.post('/setup/restore', {
    headers: { 'content-type': 'application/octet-stream' },
    data: backup,
  })
  expect(overVault.status()).toBe(409)
  const overVaultAnswer = (await overVault.json()) as { ok: boolean; error: string }
  expect(overVaultAnswer.ok).toBe(false)
  expect(overVaultAnswer.error).toContain('already has a vault')
  expect(overVaultAnswer.error).toContain('“Delete everything”')
  expect(overVaultAnswer.error).toContain(NOTHING_RESTORED)
  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])
  expect(readFileSync(dbFile()).equals(vaultBefore)).toBe(true)
  await page.screenshot({ path: m3Evidence('B-R3b-setup-with-a-vault-offers-no-restore.png') })

  // Delete everything.
  await openSettings()
  await page.getByLabel('Type “delete everything” to confirm').fill('delete everything')
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await expect(page).toHaveURL(/\/setup$/)
  await expect(page.getByRole('heading', { name: 'Choose a passphrase' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Restore from a backup file' })).toBeVisible()
  expect(readdirSync(app.dataDir)).toEqual([])
  await page.screenshot({ path: m3Evidence('B-R3c-setup-offers-restore.png'), fullPage: true })

  // The restore address has no session to check. Another site's page cannot post to it.
  const origin = `http://${HOST}:${PORT}`
  const crossSite = [
    await postRestore(backup, { origin: 'https://evil.example' }),
    await postRestore(backup, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }),
    await postRestore(backup, { 'sec-fetch-site': 'cross-site' }),
    await postRestore(backup, { origin: `http://${HOST}:3847`, 'sec-fetch-site': 'same-site' }),
    await postRestore(backup, { origin, host: 'evil.example' }),
  ]
  expect(crossSite.map((response) => response.status)).toEqual([403, 403, 403, 403, 403])
  // A plain HTML form cannot send the bytes the way the address wants them, even from this origin.
  const asForm = await rawRequest(
    'POST',
    '/setup/restore',
    { origin, 'content-type': 'application/x-www-form-urlencoded' },
    'file=backup'
  )
  expect(asForm.status).toBe(415)
  expect(readdirSync(app.dataDir)).toEqual([])

  // A text file.
  const refused: string[] = []
  const expectRefusal = async (path: string, reason: RegExp, shotPath: string) => {
    await restoreFile(path)
    const alert = page.getByTestId('restore-error')
    await expect(alert).toContainText(reason)
    await expect(alert).toContainText(NOTHING_RESTORED)
    await expect(page).toHaveURL(/\/setup$/)
    expect(readdirSync(app.dataDir), path).toEqual([])
    // Another file can be tried straight away.
    await expect(page.getByRole('button', { name: 'Restore', exact: true })).toBeEnabled()
    await page.screenshot({ path: shotPath, fullPage: true, animations: 'disabled' })
    refused.push((await alert.innerText()).trim())
  }
  await expectRefusal(
    textFile,
    /not a backup of this app: it is not a database file/,
    m3Evidence('B-R3d-text-file-refused.png')
  )
  // A SQLite file that is not a vault.
  await expectRefusal(
    otherDb,
    /a database, but not a vault made by this app/,
    m3Evidence('B-R3e-other-database-refused.png')
  )
  // A file over 50 MB.
  await expectRefusal(tooBig, /larger than 50 MB/, m3Evidence('B-R3f-oversized-file-refused.png'))
  // The backup with any of its end lost, or anything added: not the size its own header gives (fix round, I4).
  const WRONG_SIZE = /not a whole backup: it is not the size its own header gives/
  await expectRefusal(cutByte, WRONG_SIZE, m3FixEvidence('I4a-backup-cut-by-one-byte-refused.png'))
  await expectRefusal(cutPage, WRONG_SIZE, m3FixEvidence('I4b-backup-cut-by-one-page-refused.png'))
  await expectRefusal(padded, WRONG_SIZE, m3FixEvidence('I4c-backup-with-one-byte-added-refused.png'))
  writeFileSync(
    m3FixEvidence('I4-damaged-or-padded-backup.log'),
    [
      `The backup downloaded from Settings is ${backup.byteLength} bytes.`,
      'Chosen on /setup and restored through the page, each was refused and the data directory was still empty afterwards:',
      `  the backup without its last byte (${backup.byteLength - 1} bytes): "${refused.at(-3)}"`,
      `  the backup without its last page (${backup.byteLength - 4096} bytes): "${refused.at(-2)}"`,
      `  the backup with one byte added (${backup.byteLength + 1} bytes): "${refused.at(-1)}"`,
      'The whole backup then restored (B-R3 continues).',
      '',
    ].join('\n')
  )

  // Key settings that ask for more than this build's own (M4, A4 item 8).
  await expectRefusal(
    costly,
    /asks for more work to unlock than this version of remove-me allows/,
    m4Evidence('A-R8b-costly-key-settings-refused.png')
  )
  writeFileSync(
    m4Evidence('A-R8-restore-refuses-costly-key-settings.log'),
    [
      `The backup downloaded from Settings records the key settings ${ownParams}.`,
      'A copy with N = 2^20, r = 16, p = 4 (inside the bounds any vault file is held to; about 2 GB per unlock attempt), chosen on /setup and restored through the page:',
      `  "${refused.at(-1)}"`,
      'The data directory was still empty afterwards. The whole backup then restored (B-R3 continues).',
      '',
    ].join('\n')
  )

  // The size is counted as the bytes arrive, whatever the upload says about itself.
  // Since M4 it is the guard in front of the framework that stops it, at the
  // same byte and with the same answer; the route then sees the upload end
  // and removes its working file within the half second the connection is
  // kept so that the answer arrives.
  const unsized = await postRestoreUnsized(60)
  expect(unsized.status).toBe(413)
  expect(unsized.body).toContain('larger than 50 MB')
  await expect.poll(() => readdirSync(app.dataDir), { timeout: 5000 }).toEqual([])

  // The backup.
  await restoreFile(backupPath)
  await expect(page).toHaveURL(/\/unlock\?restored=1$/)
  await expect(page.getByTestId('restored-notice')).toContainText('The backup was restored.')
  await expect(page.getByTestId('restored-notice')).toContainText('The vault is locked.')
  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])
  expect(statSync(dbFile()).mode & 0o777).toBe(0o600)
  await page.screenshot({ path: m3Evidence('B-R3g-restored-and-locked.png') })

  // Locked: nothing opens until the passphrase the backup was made under is given.
  await page.goto('/profile')
  await expect(page).toHaveURL(/\/unlock$/)
  await tryUnlock(PASSPHRASE)
  await expectRefused()
  await tryUnlock(NEW_PASSPHRASE)
  await expectUnlocked()

  // Profile, requests, events and the complaint are all there, as they read before.
  const pagesAfter = await everyPage()
  expect(pagesAfter).toEqual(pagesBefore)
  expect({
    requests: query('SELECT id, status, ref_token, sent_at, due_at, complaint_sent_at, complaint_due_at FROM requests ORDER BY id'),
    events: query('SELECT id, request_id, type, occurred_at FROM request_events ORDER BY id'),
    identifiers: query<{ n: number }>('SELECT count(*) AS n FROM identifiers')[0].n,
  }).toEqual(rowsBefore)
  await page.goto('/profile')
  await page.screenshot({ path: m3Evidence('B-R3h-restored-profile.png'), fullPage: true })
  await page.goto('/requests')
  await page.screenshot({ path: m3Evidence('B-R3i-restored-requests.png'), fullPage: true })
  await page.goto(made.answered.url)
  await expect(page.getByTestId('timeline-note')).toHaveText(ACK_NOTE)
  await page.screenshot({ path: m3Evidence('B-R3j-restored-events.png'), fullPage: true })
  await page.goto(`${made.overdue.url}/complaint`)
  await expect(page.getByTestId('complaint-status')).toContainText('Complaint sent')
  await page.screenshot({ path: m3Evidence('B-R3k-restored-complaint.png'), fullPage: true })
  // The recovery key the backup was made under opens it too.
  await lock()
  await tryUnlock(keys[2], 'recovery key')
  await expectUnlocked()

  // And again: with the restored vault in place, a second restore is refused.
  const again = await page.request.post('/setup/restore', {
    headers: { 'content-type': 'application/octet-stream' },
    data: backup,
  })
  expect(again.status()).toBe(409)
  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])

  writeFileSync(
    m3Evidence('B-R3-backup-restore.log'),
    [
      `Backup downloaded from Settings: ${backup.byteLength} bytes, a SQLite file that passes integrity_check. The data directory held only remove-me.db afterwards.`,
      'With the vault in place: /setup says "Already set up" and has no restore control; POST /setup/restore with the backup answers 409:',
      `  "${overVaultAnswer.error}"`,
      '  The database file was byte for byte the same afterwards. Settings says to use "Delete everything" first.',
      'After "Delete everything": /setup offers "Restore from a backup file"; the data directory is empty.',
      `POST /setup/restore with the backup from another origin, marked cross-site, from another port, or with a foreign Host: ${crossSite.map((response) => response.status).join(', ')}. As a form post from this origin: ${asForm.status}. Data directory still empty.`,
      'Refused through the page, each with the data directory still empty afterwards:',
      ...refused.map((message) => `  "${message}"`),
      `An upload of 60 MB that does not state its length: ${unsized.status}, and the data directory is still empty.`,
      'The backup itself: restored; the browser is sent to /unlock, which says "The backup was restored. The vault is locked."; remove-me.db is the only file, mode 0600.',
      `The passphrase from before B-R1: "${GENERIC_UNLOCK_ERROR}". The passphrase the backup was made under unlocks, and so does its recovery key.`,
      'The text of the profile, the requests list, the request with a reply (its timeline and note), the overdue request and its complaint equals the text before the backup. The rows of requests and request_events, and the number of identifiers, are the same.',
      'A second restore over the restored vault: 409.',
      '',
    ].join('\n')
  )
})

test('B-R4: an invisible-only body is refused; the prepare page shows the limits; the guided form shows +61 491 570 156; two /healthz requests in a row make one write', async () => {
  // A letter made only of characters that cannot be seen: a zero-width space, a byte-order mark, a no-break space.
  await prepareRequest(page, COTALITY)
  const letter = page.getByLabel('Letter')
  await expect(letter).toBeVisible()
  await page.waitForLoadState('networkidle')
  const original = await letter.inputValue()
  const ref = (await page.getByTestId('request-ref').innerText()).trim()
  await letter.fill('​﻿ ')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The letter is empty.' })).toHaveCount(1)
  await page.getByRole('button', { name: 'I’ve sent it' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The letter is empty.' })).toHaveCount(2)
  await expect(page).toHaveURL(/\/requests\/[0-9a-f-]{36}$/)
  expect(query(`SELECT status, sent_at FROM requests WHERE ref_token = '${ref}'`)).toEqual([{ status: 'draft', sent_at: null }])
  await page.screenshot({ path: m3Evidence('B-R4a-invisible-only-letter-refused.png'), fullPage: true })
  // With its words back, the same letter can be recorded as sent.
  await letter.fill(original)
  await expect(page.getByTestId('changed-wording-notice')).toHaveCount(0)
  await page.getByRole('button', { name: 'I’ve sent it' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  expect(query(`SELECT status FROM requests WHERE ref_token = '${ref}'`)).toEqual([{ status: 'sent' }])

  // The prepare screen shows the entry's limits.
  await openPrepareForm(page, EXPERIAN)
  await expect(page.getByTestId('broker-limits')).toContainText('Limits')
  await expect(page.getByTestId('broker-limits')).toContainText(EXPERIAN_LIMIT)
  await page.screenshot({ path: m3Evidence('B-R4b-prepare-screen-shows-limits.png'), fullPage: true })
  // An entry with no limits shows no empty box.
  await openPrepareForm(page, QUANTIUM)
  const quantiumLimits = await page.getByTestId('broker-limits').count()

  // The guided form: the phone number in international form, the contact email in the Email field.
  await page.goto(formDraftUrl)
  const fields = page.getByTestId('form-field')
  const phoneField = fields.filter({ hasText: 'Mobile Phone' })
  await expect(phoneField.getByTestId('field-value')).toHaveText(MOBILE_INTERNATIONAL)
  await expect(fields.first()).toContainText('Email')
  await expect(fields.first().getByTestId('field-value')).toHaveText(PERSONA.email)
  expect(await main().innerText()).not.toContain(PERSONA.mobile)
  await page.waitForLoadState('networkidle')
  await phoneField.getByRole('button', { name: 'Copy Mobile Phone' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MOBILE_INTERNATIONAL)
  await page.screenshot({ path: m3Evidence('B-R4c-guided-form-international-phone.png'), fullPage: true })

  // /healthz: a new process, and nothing else asking the server for anything.
  await page.goto('about:blank')
  await app.restart()
  const touched = () => statSync(app.dataDir, { bigint: true }).mtimeNs
  const listing = () => readdirSync(app.dataDir)
  const atStart = touched()
  const first = await rawRequest('GET', '/healthz', {})
  const afterFirst = touched()
  await new Promise((resolve) => setTimeout(resolve, 300))
  const second = await rawRequest('GET', '/healthz', {})
  const afterSecond = touched()
  const third = await rawRequest('GET', '/healthz', {})
  const afterThird = touched()
  expect([first.status, second.status, third.status]).toEqual([200, 200, 200])
  expect([first.body, second.body, third.body]).toEqual(['{"status":"ok"}', '{"status":"ok"}', '{"status":"ok"}'])
  expect(first.headers['cache-control']).toBe('no-store')
  // The first request wrote its scratch file into the data directory and removed it; the next two wrote nothing.
  expect(afterFirst).toBeGreaterThan(atStart)
  expect(afterSecond).toBe(afterFirst)
  expect(afterThird).toBe(afterFirst)
  expect(listing()).toEqual(['remove-me.db'])

  writeFileSync(
    m3Evidence('B-R4-minor-batch.log'),
    [
      `Draft ${ref} (a letter by email): the body replaced by a zero-width space, a byte-order mark and a no-break space. "Save changes": "The letter is empty." "I've sent it": "The letter is empty." The request is still a draft with no sent date.`,
      `Prepare screen for ${EXPERIAN}: a "Limits" box with "${EXPERIAN_LIMIT}". For ${QUANTIUM}, whose entry lists none: ${quantiumLimits} such boxes.`,
      `Guided form for ${EXPERIAN}: the "Mobile Phone" field shows "${MOBILE_INTERNATIONAL}" (Copy gives the same), the "Email" field shows the contact email, and "${PERSONA.mobile}" is nowhere on the page.`,
      '/healthz, three requests to a newly started server with nothing else running:',
      `  data directory last changed (ns): before ${atStart}; after the 1st ${afterFirst}; after the 2nd ${afterSecond}; after the 3rd ${afterThird}`,
      '  → the first request made the one write; the second and third reused its result. All three answered 200 {"status":"ok"} with cache-control: no-store.',
      '',
    ].join('\n')
  )
  expect(quantiumLimits).toBe(0)
})

test('nothing in these checks left the app', async () => {
  expect(outside).toEqual([])
  writeFileSync(
    m3Evidence('B-no-outside-requests.log'),
    `Requests the browser made outside ${BASE_URL} during the Part B checks: ${outside.length}\n`
  )
})
