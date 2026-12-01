/**
 * M1 runtime checklist, the slice itself: R8 to R14, and R6 with real data.
 * One server, one browser context, in order: each step builds on the last.
 *
 * Only the fake persona is typed in, and nothing here contacts a broker:
 * the tests read the generated letter, they never follow a broker link.
 */
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  PASSPHRASE,
  PERSONA,
  VERIFIED_BROKERS,
  VERIFIED_EMAILS,
  evidence,
  startApp,
  type AppServer,
} from './support/app'
import { completeOnboarding, prepareRequest, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })

const EQUIFAX = 'Equifax Australia Marketing Services'
const EQUIFAX_LEGAL = 'Equifax Australia Marketing Services Pty Limited'
const EXPERIAN = 'Experian Australia'
const EXPERIAN_FORM = 'https://www.experian.com.au/data-and-marketing/consumer-opt-out'
const EQUIFAX_SOURCE = 'https://www.equifax.com.au/privacy'
const WORDING_NOTICE = "The wording was checked against the regulator's published text on 1 December 2026"
const EQUIFAX_EMAIL = 'customercomplaintsAU@equifax.com'
const REF_PATTERN = /^RM-[2-9A-HJKMNP-Z]{6}$/
const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const SECRETS = [PERSONA.firstName, PERSONA.lastName, PERSONA.email]

let app: AppServer
let context: BrowserContext
let page: Page
let scratch: string

/** The request sent today, and the one sent 31 days ago. */
const first = { url: '', ref: '', body: '' }
const second = { url: '', ref: '', subject: '' }

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'proving-slice' })
  scratch = mkdtempSync(join(tmpdir(), 'remove-me-e2e-files-'))
  context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  page = await context.newPage()
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
})

/** A local calendar date `offset` days from today. */
function day(offset: number): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
}

function iso(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** For example `1 December 2026`. */
function long(date: Date): string {
  return `${date.getDate()} ${date.toLocaleDateString('en-AU', { month: 'long' })} ${date.getFullYear()}`
}

/**
 * The letter as checked against the OAIC's published text of APP 7, for the
 * email channel (no postal address block). Kept here as its own copy, so the
 * app's template is checked against it and not against itself.
 */
function briefLetter(ref: string, date: string): { subject: string; body: string } {
  return {
    subject: `Request under Australian Privacy Principle 7 (ref ${ref})`,
    body: [
      date,
      '',
      'Privacy Officer',
      EQUIFAX_LEGAL,
      '',
      'Dear Privacy Officer,',
      '',
      'I am writing about personal information you may hold about me. These details should let you find my records:',
      '',
      `Name: ${FULL_NAME}`,
      `Email: ${PERSONA.email}`,
      '',
      'I make the following requests under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth):',
      '',
      '1. Do not send me direct marketing communications.',
      '2. Do not use or disclose my personal information for the purpose of facilitating direct marketing by other organisations. Please remove me from any marketing list, data set or audience that you sell, rent, license or otherwise supply.',
      '3. Tell me the source of the personal information you hold about me.',
      '',
      `Australian Privacy Principle 7.7 requires you to give effect to requests 1 and 2 within a reasonable period, to tell me your source within a reasonable period unless that is impracticable or unreasonable, and not to charge me for any of this. Please confirm in writing to ${PERSONA.email} once this has been done.`,
      '',
      'If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.',
      '',
      `Please quote reference ${ref} in your reply.`,
      '',
      'Yours faithfully,',
      FULL_NAME,
    ].join('\n'),
  }
}

/** True when `needle` is in `haystack` as UTF-8 or UTF-16 (either byte order). */
function holdsText(haystack: Buffer, needle: string): boolean {
  const utf16le = Buffer.from(needle, 'utf16le')
  const utf16be = Buffer.from(utf16le).swap16()
  return (
    haystack.includes(Buffer.from(needle, 'utf8')) ||
    haystack.includes(utf16le) ||
    haystack.includes(utf16be)
  )
}

/** Every spelling of the persona's details that the scan looks for. */
function needles(): string[] {
  return SECRETS.flatMap((secret) => [secret, secret.toLowerCase(), secret.toUpperCase()])
}

function query<T>(file: string, sql: string): T[] {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

function dbFile(): string {
  return join(app.dataDir, 'remove-me.db')
}

function row(ref: string) {
  return page.locator(`[data-testid="request-row"][data-ref="${ref}"]`)
}

async function unlock() {
  await expect(page).toHaveURL(/\/unlock$/)
  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
}

/** The stop-marketing letter by email, with only the name and the contact email: the form's defaults. */
async function prepareEquifaxRequest() {
  await prepareRequest(page, EQUIFAX)
  await expect(page.getByRole('heading', { name: `Request to ${EQUIFAX}`, exact: true })).toBeVisible()
}

test('set up the vault for the slice', async () => {
  // A new vault has no profile yet, so the app opens on the onboarding wizard.
  await setUpVault(page)
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/onboarding$/)
  expect(query(dbFile(), 'SELECT id FROM profiles')).toHaveLength(0)
})

test('R8: the profile is saved for the persona and shown again after reload', async () => {
  // The slice uses the smallest profile: the name, Queensland and the contact
  // email (what a profile held before the wizard existed). The full wizard
  // and the profile cards are checked in profile.spec.ts.
  await page.goto('/onboarding')
  await completeOnboarding(page, 'minimal')

  await page.goto('/profile')
  const name = page.getByRole('region', { name: 'Name', exact: true })
  const emails = page.getByRole('region', { name: 'Email addresses' })
  const place = page.getByRole('region', { name: 'Where you live' })
  await expect(name.getByTestId('profile-name')).toHaveText(FULL_NAME)
  await expect(emails).toContainText(PERSONA.email)
  await expect(place).toContainText('Queensland, Australia')
  await page.screenshot({ path: evidence('R8a-profile-saved.png'), fullPage: true })

  await page.reload()
  await expect(name.getByTestId('profile-name')).toHaveText(FULL_NAME)
  await expect(emails).toContainText(PERSONA.email)
  await expect(emails.getByRole('listitem')).toContainText('Brokers reply to this address')
  await expect(place).toContainText('Queensland, Australia')
  await page.screenshot({ path: evidence('R8b-profile-shown-after-reload.png'), fullPage: true })

  // Stored as the brief says: a jurisdiction code, and one contact-mailbox email row.
  expect(query(dbFile(), 'SELECT jurisdiction FROM profiles')).toEqual([{ jurisdiction: PERSONA.jurisdiction }])
  expect(query(dbFile(), 'SELECT kind, is_contact_mailbox FROM identifiers')).toEqual([
    { kind: 'email', is_contact_mailbox: 1 },
  ])

  // Nothing personal went into the address bar or browser storage.
  expect(page.url()).not.toContain(PERSONA.lastName)
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
})

test('R9: /brokers shows both verified registry entries with verification date and source link', async () => {
  await page.goto('/brokers')
  const verified = `Last verified ${long(new Date(2026, 11, 1))}`

  const equifax = page.getByRole('article', { name: EQUIFAX })
  await expect(equifax).toBeVisible()
  await expect(equifax).toContainText(verified)
  await expect(equifax.getByRole('link', { name: EQUIFAX_SOURCE })).toHaveAttribute('href', EQUIFAX_SOURCE)
  await expect(equifax).toContainText('GPO Box 13294')
  await expect(equifax).toContainText('BRISBANE QLD 4001')
  await expect(equifax).toContainText('This covers marketing data only.')
  await expect(equifax.getByRole('link', { name: `Prepare request for ${EQUIFAX}` })).toHaveAttribute(
    'href',
    '/brokers/equifax-marketing-au/prepare'
  )

  const experian = page.getByRole('article', { name: EXPERIAN })
  await expect(experian).toBeVisible()
  await expect(experian).toContainText(verified)
  for (const link of await experian.getByRole('link', { name: EXPERIAN_FORM }).all()) {
    await expect(link).toHaveAttribute('href', EXPERIAN_FORM)
    await expect(link).toHaveAttribute('rel', /noreferrer/)
  }
  await expect(experian.getByRole('link', { name: EXPERIAN_FORM })).toHaveCount(2) // the form and the source
  await expect(experian).toContainText('This opt-out covers marketing data only.')
  // Web form only: a guided request is offered for it (checked in requests.spec.ts), never a letter.
  await expect(experian.getByRole('link', { name: `Prepare request for ${EXPERIAN}` })).toHaveAttribute(
    'href',
    '/brokers/experian-au/prepare'
  )
  await expect(experian).toContainText('The form asks for: Email (required), Secondary Email Address, First Name')

  // The unverified entries of the old US list are not among them (requests.spec.ts opens that list).
  await expect(page.getByRole('article')).toHaveCount(VERIFIED_BROKERS)
  // Every email address shown was read from a company's own site, and
  // nothing is called a deletion.
  await expect(equifax).toContainText(EQUIFAX_EMAIL)
  const text = await page.getByRole('main').innerText()
  const shown = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? []
  expect(shown).toContain(EQUIFAX_EMAIL)
  expect(shown.filter((address) => !VERIFIED_EMAILS.includes(address))).toEqual([])
  expect(text).not.toMatch(/delet|eras/i)
  await page.screenshot({ path: evidence('R9-brokers-registry.png'), fullPage: true })
})

test('R10: the prepared letter to Equifax has the exact wording, the persona, the address, a reference and the notice', async () => {
  await prepareEquifaxRequest()
  first.url = page.url()

  first.ref = (await page.getByTestId('request-ref').innerText()).trim()
  expect(first.ref).toMatch(REF_PATTERN)
  await expect(page.getByTestId('request-status')).toHaveText('Draft')

  const expected = briefLetter(first.ref, long(day(0)))
  await expect(page.getByLabel('Subject')).toHaveValue(expected.subject)
  await expect(page.getByLabel('Letter')).toHaveValue(expected.body)
  first.body = expected.body

  await expect(page.getByTestId('wording-notice')).toContainText(WORDING_NOTICE)
  await expect(page.getByTestId('wording-notice')).toContainText('This is not legal advice.')
  await expect(page.getByTestId('draft-wording-notice')).toHaveCount(0)
  await expect(page.getByTestId('recipient-email')).toHaveText(EQUIFAX_EMAIL)
  expect(await page.getByRole('main').innerText()).not.toMatch(/delet|eras/i)

  await page.screenshot({ path: evidence('R10-letter-preview.png'), fullPage: true })
  writeFileSync(
    evidence('R10-letter-as-shown.txt'),
    `Subject: ${await page.getByLabel('Subject').inputValue()}\n\n${await page.getByLabel('Letter').inputValue()}\n`
  )
})

test('R11: "Copy letter" puts the letter text on the clipboard', async () => {
  await page.goto(first.url)
  const expected = briefLetter(first.ref, long(day(0)))

  await page.evaluate(() => navigator.clipboard.writeText('not the letter'))
  await expect(async () => {
    await page.getByRole('button', { name: 'Copy letter' }).click({ timeout: 2000 })
    await expect(page.getByRole('status').filter({ hasText: 'Copied to the clipboard.' })).toBeVisible({ timeout: 2000 })
  }).toPass()

  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard).toBe(`Subject: ${expected.subject}\n\n${expected.body}`)

  await page.screenshot({ path: evidence('R11-letter-copied.png'), fullPage: true })
  writeFileSync(evidence('R11-clipboard.txt'), clipboard + '\n')
})

test('R12: "I\'ve sent it" shows the request as sent and due in 30 days; sent 31 days ago it is overdue', async () => {
  // Sent today (the default date).
  await page.goto(first.url)
  await expect(page.getByLabel('Date sent')).toHaveValue(iso(day(0)))
  await expect(async () => {
    await page.getByRole('button', { name: 'I’ve sent it' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()

  await expect(row(first.ref)).toContainText(EQUIFAX)
  await expect(row(first.ref).getByTestId('request-state')).toHaveText('Sent')
  await expect(row(first.ref).getByTestId('request-sent')).toHaveText(long(day(0)))
  await expect(row(first.ref).getByTestId('request-due')).toHaveText(long(day(30)))
  await expect(row(first.ref).getByText('Overdue')).toHaveCount(0)
  await expect(page.getByTestId('count-waiting')).toHaveText('1')
  await expect(page.getByTestId('count-needs-you')).toHaveText('0')
  await expect(page.getByTestId('attention-empty')).toHaveText('Nothing needs your attention.')
  await page.screenshot({ path: evidence('R12a-sent-with-due-date.png'), fullPage: true })

  // A second request, with an edited subject, sent 31 days ago.
  await prepareEquifaxRequest()
  second.url = page.url()
  second.ref = (await page.getByTestId('request-ref').innerText()).trim()
  expect(second.ref).not.toBe(first.ref)

  second.subject = `${briefLetter(second.ref, '').subject} (second copy)`
  await expect(async () => {
    await page.getByLabel('Subject').fill(second.subject)
    await page.getByRole('button', { name: 'Save changes' }).click({ timeout: 2000 })
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible({ timeout: 3000 })
  }).toPass()
  await page.reload()
  await expect(page.getByLabel('Subject')).toHaveValue(second.subject)

  // A date in the future is refused.
  await page.getByLabel('Date sent').fill(iso(day(3)))
  await expect(async () => {
    await page.getByRole('button', { name: 'I’ve sent it' }).click({ timeout: 2000 })
    await expect(page.getByRole('alert').filter({ hasText: 'The sent date cannot be in the future.' })).toBeVisible({ timeout: 3000 })
  }).toPass()
  await expect(page).toHaveURL(second.url)

  // So is one more than a year back.
  await page.getByLabel('Date sent').fill(iso(day(-400)))
  await page.getByRole('button', { name: 'I’ve sent it' }).click()
  await expect(
    page.getByRole('alert').filter({ hasText: 'The sent date cannot be more than a year ago.' })
  ).toBeVisible()
  await expect(page).toHaveURL(second.url)

  await page.getByLabel('Date sent').fill(iso(day(-31)))
  await page.getByRole('button', { name: 'I’ve sent it' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)

  await expect(row(second.ref).getByTestId('request-state')).toHaveText('Sent')
  await expect(row(second.ref).getByTestId('request-sent')).toHaveText(long(day(-31)))
  await expect(row(second.ref).getByTestId('request-due')).toContainText(long(day(-1)))
  await expect(row(second.ref).getByText('Overdue')).toBeVisible()
  await expect(row(first.ref).getByText('Overdue')).toHaveCount(0)
  // Since M3 an overdue request is counted under "Needs you" and listed under "Needs your attention".
  await expect(page.getByTestId('count-waiting')).toHaveText('1')
  await expect(page.getByTestId('count-needs-you')).toHaveText('1')
  await expect(page.getByTestId('attention-row')).toHaveCount(1)
  await expect(page.getByTestId('attention-row')).toHaveAttribute('data-ref', second.ref)
  await page.screenshot({ path: evidence('R12b-sent-31-days-ago-is-overdue.png'), fullPage: true })

  // Overdue is derived when the page is rendered: the database holds only the state and the dates.
  const stored = query<Record<string, unknown>>(dbFile(), 'SELECT * FROM requests ORDER BY sent_at')
  expect(stored.map((item) => [item.status, item.sent_at, item.due_at])).toEqual([
    ['sent', iso(day(-31)), iso(day(-1))],
    ['sent', iso(day(0)), iso(day(30))],
  ])
  expect(Object.keys(stored[0]).filter((column) => /overdue/i.test(column))).toEqual([])
  expect(JSON.stringify(stored)).not.toMatch(/overdue/i)

  // The requests list has both, and a sent letter can be read but no longer edited.
  await page.goto('/requests')
  await expect(page.getByTestId('request-row')).toHaveCount(2)
  await page.goto(second.url)
  await expect(page.getByTestId('request-status')).toHaveText('Sent')
  await expect(page.getByText(second.subject)).toBeVisible()
  await expect(page.getByLabel('Letter')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'I’ve sent it' })).toHaveCount(0)
  await expect(page.getByRole('main').getByText('Overdue')).toBeVisible()
  await page.screenshot({ path: evidence('R12c-sent-request-read-only.png'), fullPage: true })
})

test('R13: the database file holds none of the persona\'s details in readable form', async () => {
  // The data is there: one profile, one identifier, two requests with their histories.
  expect(query(dbFile(), 'SELECT id FROM profiles')).toHaveLength(1)
  expect(query(dbFile(), 'SELECT id FROM identifiers')).toHaveLength(1)
  expect(query(dbFile(), 'SELECT id FROM requests')).toHaveLength(2)
  expect(query(dbFile(), 'SELECT id FROM request_events')).toHaveLength(4)
  for (const table of ['profiles', 'identifiers', 'requests']) {
    for (const item of query<{ sealed: string }>(dbFile(), `SELECT sealed FROM ${table}`)) {
      expect(item.sealed, table).toMatch(/^s1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/)
    }
  }

  const lines: string[] = []
  const files = readdirSync(app.dataDir)
  expect(files).toContain('remove-me.db')
  for (const name of files) {
    const bytes = readFileSync(join(app.dataDir, name))
    for (const needle of needles()) {
      const found = holdsText(bytes, needle)
      lines.push(`${found ? 'FOUND    ' : 'not found'}  ${name} (${bytes.length} bytes)  "${needle}"  UTF-8, UTF-16LE, UTF-16BE`)
      expect(found, `${needle} in ${name}`).toBe(false)
    }
  }

  // The server's own output has none of it either.
  const log = readFileSync(app.logPath)
  for (const needle of needles()) {
    const found = holdsText(log, needle)
    lines.push(`${found ? 'FOUND    ' : 'not found'}  server log  "${needle}"`)
    expect(found, `${needle} in the server log`).toBe(false)
  }

  // The scan itself works: the broker's name is stored in the clear, and it is found.
  expect(holdsText(readFileSync(dbFile()), EQUIFAX)).toBe(true)
  lines.push(`control: "${EQUIFAX}" (public registry data) is found in remove-me.db, so the scan can see text`)

  writeFileSync(evidence('R13-plaintext-scan.log'), lines.join('\n') + '\n')
})

test('R6 (with data): after a restart the vault is locked, and after unlock the profile and requests are intact', async () => {
  const before = {
    profiles: query(dbFile(), 'SELECT * FROM profiles'),
    identifiers: query(dbFile(), 'SELECT * FROM identifiers'),
    requests: query(dbFile(), 'SELECT * FROM requests ORDER BY id'),
    events: query(dbFile(), 'SELECT * FROM request_events ORDER BY id'),
  }

  await app.restart()

  for (const path of ['/dashboard', '/profile', '/requests', new URL(first.url).pathname]) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/unlock$/)
  }
  // The backup is not handed out while locked.
  expect((await page.request.get('/settings/backup')).status()).toBe(401)
  await page.screenshot({ path: evidence('R6c-locked-after-restart-with-data.png') })

  await unlock()

  await expect(row(first.ref).getByTestId('request-state')).toHaveText('Sent')
  await expect(row(first.ref).getByTestId('request-due')).toHaveText(long(day(30)))
  await expect(row(second.ref).getByText('Overdue')).toBeVisible()
  await page.screenshot({ path: evidence('R6d-dashboard-intact-after-restart.png'), fullPage: true })

  await page.goto('/profile')
  await expect(page.getByTestId('profile-name')).toHaveText(FULL_NAME)
  await expect(page.getByRole('region', { name: 'Email addresses' })).toContainText(PERSONA.email)
  await expect(page.getByTestId('profile-place')).toHaveText('Queensland, Australia')
  await page.screenshot({ path: evidence('R6e-profile-intact-after-restart.png'), fullPage: true })

  await page.goto(first.url)
  await expect(page.getByTestId('request-ref')).toHaveText(first.ref)
  await expect(page.getByTestId('sent-letter-body')).toHaveText(first.body)
  await page.screenshot({ path: evidence('R6f-letter-intact-after-restart.png'), fullPage: true })

  const after = {
    profiles: query(dbFile(), 'SELECT * FROM profiles'),
    identifiers: query(dbFile(), 'SELECT * FROM identifiers'),
    requests: query(dbFile(), 'SELECT * FROM requests ORDER BY id'),
    events: query(dbFile(), 'SELECT * FROM request_events ORDER BY id'),
  }
  expect(after).toEqual(before)
  writeFileSync(
    evidence('R6-restart-with-data.log'),
    [
      'Server stopped and started again on the same data directory.',
      'Data pages and /settings/backup refused until unlock (redirect to /unlock, 401).',
      'After unlock: the dashboard rows, the profile page and the sent letter match what was entered before the restart.',
      `Rows identical before and after: profiles ${after.profiles.length}, identifiers ${after.identifiers.length}, requests ${after.requests.length}, request_events ${after.events.length}`,
      '',
    ].join('\n')
  )
})

test('R14: the backup is a valid SQLite file; "Delete everything" returns to /setup and leaves no database', async () => {
  await page.goto('/settings')

  let backupPath = ''
  await expect(async () => {
    const download = page.waitForEvent('download', { timeout: 5000 })
    await page.getByRole('link', { name: 'Download backup' }).click({ timeout: 2000 })
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^remove-me-backup-\d{4}-\d{2}-\d{2}\.db$/)
    backupPath = join(scratch, file.suggestedFilename())
    await file.saveAs(backupPath)
  }).toPass()

  const backup = readFileSync(backupPath)
  expect(backup.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\u0000')
  expect(query(backupPath, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }])
  expect(query(backupPath, 'SELECT id FROM vault_meta')).toHaveLength(1)
  expect(query(backupPath, 'SELECT id FROM profiles')).toHaveLength(1)
  expect(query(backupPath, 'SELECT ref_token FROM requests ORDER BY ref_token')).toEqual(
    [first.ref, second.ref].sort().map((ref_token) => ({ ref_token }))
  )
  for (const needle of needles()) expect(holdsText(backup, needle), `${needle} in the backup`).toBe(false)
  await page.screenshot({ path: evidence('R14a-settings.png'), fullPage: true })

  // The button stays off until the words are typed.
  const confirm = page.getByLabel('Type “delete everything” to confirm')
  const destroy = page.getByRole('button', { name: 'Delete everything' })
  await expect(destroy).toBeDisabled()
  await expect(async () => {
    await confirm.fill('delete everythin')
    await expect(destroy).toBeDisabled({ timeout: 1000 })
    await confirm.fill('delete everything')
    await expect(destroy).toBeEnabled({ timeout: 2000 })
  }).toPass()
  await page.screenshot({ path: evidence('R14b-delete-confirmation-typed.png'), fullPage: true })

  await destroy.click()
  await expect(page).toHaveURL(/\/setup$/)
  await expect(page.getByRole('heading', { name: 'Choose a passphrase' })).toBeVisible()
  expect(readdirSync(app.dataDir)).toEqual([])
  expect((await context.cookies()).find((cookie) => cookie.name === 'rm_session')).toBeUndefined()
  for (const path of ['/dashboard', '/profile', '/requests', new URL(first.url).pathname, '/unlock']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/setup$/)
  }
  expect((await page.request.get('/settings/backup')).status()).toBe(401)
  expect(readdirSync(app.dataDir)).toEqual([])
  await page.screenshot({ path: evidence('R14c-back-at-setup-after-delete.png') })

  // The backup is usable: put back by hand, as the settings page describes, it opens with the same passphrase.
  copyFileSync(backupPath, dbFile())
  await app.restart()
  await page.goto('/')
  await unlock()
  await expect(row(first.ref).getByTestId('request-state')).toHaveText('Sent')
  await page.goto('/profile')
  await expect(page.getByTestId('profile-name')).toHaveText(FULL_NAME)
  await page.screenshot({ path: evidence('R14d-backup-restored-by-hand.png'), fullPage: true })

  writeFileSync(
    evidence('R14-backup-and-delete.log'),
    [
      `Backup downloaded: ${backup.length} bytes, SQLite header present, integrity_check ok, 1 vault, 1 profile, 2 requests, no persona text.`,
      'After "Delete everything": browser at /setup, data directory empty, session cookie gone, data pages redirect to /setup.',
      'Backup copied back as remove-me.db and the server restarted: unlocks with the original passphrase, profile and requests present.',
      '',
    ].join('\n')
  )
})
