/**
 * M1 runtime checklist, security core: R1 to R7.
 * One server, one browser context, in order: each step builds on the last.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { HOST, PASSPHRASE, PORT, REPO_ROOT, evidence, startApp, type AppServer } from './support/app'
import { completeOnboarding } from './support/flows'

test.describe.configure({ mode: 'serial' })

const GENERIC_UNLOCK_ERROR = 'That did not unlock the vault. Check it and try again.'
const RECOVERY_KEY_PATTERN = /^[A-Z2-7]{4}(-[A-Z2-7]{4}){7}$/
const DATA_PAGES = ['/dashboard', '/brokers', '/requests', '/profile', '/settings']

let app: AppServer
let context: BrowserContext
let page: Page
let recoveryKey = ''

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'vault' })
  context = await browser.newContext()
  page = await context.newPage()
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

/** Clicks Lock until it takes effect (the first click can land before the page is interactive). */
async function lockFromUi() {
  await expect(async () => {
    await page.getByRole('button', { name: 'Lock', exact: true }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/unlock$/, { timeout: 3000 })
  }).toPass()
}

function readVaultMeta(dataDir: string) {
  const db = new DatabaseSync(join(dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return db.prepare('SELECT * FROM vault_meta').all()
  } finally {
    db.close()
  }
}

interface RawResponse {
  status: number
  body: string
}

/** A request with full control of the headers, which a browser does not allow. */
function rawRequest(method: string, path: string, headers: Record<string, string>): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: HOST, port: PORT, method, path, headers }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

test('R1: a fresh data directory with no .env redirects / to /setup', async () => {
  const envFiles = readdirSync(REPO_ROOT).filter((name) => name.startsWith('.env'))
  expect(envFiles).toEqual([])
  expect(readdirSync(app.dataDir)).toEqual([])

  await page.goto('/')
  await expect(page).toHaveURL(/\/setup$/)
  await expect(page.getByRole('heading', { name: 'Choose a passphrase' })).toBeVisible()
  // Looking at the app does not create a database.
  expect(readdirSync(app.dataDir)).toEqual([])

  // Nothing behind the vault is reachable before setup.
  for (const path of [...DATA_PAGES, '/unlock']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/setup$/)
  }
  await page.screenshot({ path: evidence('R1-fresh-start-redirects-to-setup.png') })
})

test('R2: setup rejects a short or mismatched passphrase, then shows the recovery key once', async () => {
  await page.goto('/setup')
  const passphrase = page.getByLabel('Passphrase', { exact: true })
  const confirmation = page.getByLabel('Type it again')
  const submit = page.getByRole('button', { name: 'Create vault' })

  // Too short (11 characters).
  await passphrase.fill('elevenchars')
  await confirmation.fill('elevenchars')
  await submit.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Use at least 12 characters.' })).toBeVisible()
  await page.screenshot({ path: evidence('R2a-short-passphrase-rejected.png') })

  // Long enough, but the confirmation differs.
  await passphrase.fill(PASSPHRASE)
  await confirmation.fill(PASSPHRASE + '!')
  await submit.click()
  await expect(page.getByRole('alert').filter({ hasText: 'The two passphrases do not match.' })).toBeVisible()
  await page.screenshot({ path: evidence('R2b-mismatched-passphrase-rejected.png') })

  // Neither attempt created a vault.
  await page.goto('/')
  await expect(page).toHaveURL(/\/setup$/)

  // A valid passphrase.
  await passphrase.fill(PASSPHRASE)
  await confirmation.fill(PASSPHRASE)
  await submit.click()

  const key = page.getByTestId('recovery-key')
  await expect(key).toBeVisible()
  recoveryKey = (await key.textContent())?.trim() ?? ''
  expect(recoveryKey).toMatch(RECOVERY_KEY_PATTERN)

  const proceed = page.getByRole('button', { name: 'Continue' })
  await expect(proceed).toBeDisabled()
  await page.screenshot({ path: evidence('R2c-recovery-key-shown.png') })

  await expect(async () => {
    await page.getByLabel('I have saved my recovery key').check({ timeout: 2000 })
    await expect(proceed).toBeEnabled({ timeout: 2000 })
  }).toPass()
  await proceed.click()
  // A new vault has no profile yet: the app opens on the onboarding wizard.
  await expect(page).toHaveURL(/\/onboarding$/)
  await expect(page.getByRole('heading', { name: 'Your details', level: 1 })).toBeVisible()
  for (const label of ['Dashboard', 'Brokers', 'Requests', 'Profile', 'Settings']) {
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Lock', exact: true })).toBeVisible()
  await page.screenshot({ path: evidence('R2d-reaches-the-app.png') })

  // The session cookie has the agreed attributes.
  const cookies = await context.cookies()
  const session = cookies.find((cookie) => cookie.name === 'rm_session')
  expect(session).toMatchObject({ httpOnly: true, sameSite: 'Strict', secure: false, path: '/', expires: -1 })
  expect(cookies.map((cookie) => cookie.name)).toEqual(['rm_session'])

  // Nothing is kept in browser storage.
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)

  // With a profile saved, the dashboard opens (the later checks start from it).
  await completeOnboarding(page)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()

  // "Once": the key cannot be shown again, and setup cannot be repeated.
  await page.goto('/setup')
  await expect(page.getByRole('heading', { name: 'Already set up' })).toBeVisible()
  await expect(page.getByTestId('recovery-key')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create vault' })).toHaveCount(0)
  expect(await page.content()).not.toContain(recoveryKey)
  await page.screenshot({ path: evidence('R2e-recovery-key-not-shown-again.png') })
})

test('R3: a second browser without the cookie is sent to /unlock while the vault is unlocked', async ({
  browser,
}) => {
  const stranger = await browser.newContext()
  const other = await stranger.newPage()
  try {
    for (const path of DATA_PAGES) {
      await other.goto(path)
      await expect(other, path).toHaveURL(/\/unlock$/)
    }
    await other.goto('/')
    await expect(other).toHaveURL(/\/unlock$/)
    await other.screenshot({ path: evidence('R3-second-browser-sees-locked.png') })

    // A made-up cookie does not help.
    await stranger.addCookies([{ name: 'rm_session', value: 'A'.repeat(43), url: app.baseURL }])
    await other.goto('/dashboard')
    await expect(other).toHaveURL(/\/unlock$/)
  } finally {
    await stranger.close()
  }

  // The first browser is still in, and its pages are marked as not to be stored.
  const response = await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/dashboard$/)
  expect(response?.headers()['cache-control']).toContain('no-store')
  await page.screenshot({ path: evidence('R3-first-browser-still-unlocked.png') })
})

test('R4: Lock returns to /unlock; a wrong passphrase is rejected; the right one unlocks', async () => {
  await page.goto('/dashboard')
  await lockFromUi()
  await expect(page.getByRole('heading', { name: 'Unlock' })).toBeVisible()
  await page.screenshot({ path: evidence('R4a-locked.png') })

  // The Back button does not bring a screen from the unlocked session back.
  await page.goBack()
  await expect(page).toHaveURL(/\/unlock$/)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Lock', exact: true })).toHaveCount(0)

  // Really locked, not just moved to another page.
  for (const path of DATA_PAGES) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/unlock$/)
  }
  expect((await context.cookies()).find((cookie) => cookie.name === 'rm_session')).toBeUndefined()

  await page.getByLabel('Passphrase').fill('quokka harbour lantern 43')
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: GENERIC_UNLOCK_ERROR })).toBeVisible()
  await expect(page).toHaveURL(/\/unlock$/)
  await page.screenshot({ path: evidence('R4b-wrong-passphrase-rejected.png') })
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/unlock$/)

  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.screenshot({ path: evidence('R4c-right-passphrase-unlocks.png') })
})

test('R5: the recovery key unlocks', async () => {
  await page.goto('/dashboard')
  await lockFromUi()

  await expect(async () => {
    await page.getByRole('button', { name: 'Use your recovery key instead' }).click({ timeout: 2000 })
    await expect(page.getByLabel('Recovery key')).toBeVisible({ timeout: 2000 })
  }).toPass()

  // A well-formed but wrong key gets the same generic message.
  const wrong = (recoveryKey.startsWith('A') ? 'B' : 'A') + recoveryKey.slice(1)
  await page.getByLabel('Recovery key').fill(wrong)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: GENERIC_UNLOCK_ERROR })).toBeVisible()
  await expect(page).toHaveURL(/\/unlock$/)

  // Typed the way a person would: lower case, spaces instead of hyphens.
  await page.getByLabel('Recovery key').fill(recoveryKey.toLowerCase().replaceAll('-', ' '))
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.screenshot({ path: evidence('R5-recovery-key-unlocks.png') })
})

test('R6: after a server restart the vault is locked, and unlocking finds it intact', async () => {
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/dashboard$/)
  const before = readVaultMeta(app.dataDir)
  expect(before).toHaveLength(1)

  await app.restart()

  // The browser still holds its old cookie; the server no longer holds the key.
  expect((await context.cookies()).some((cookie) => cookie.name === 'rm_session')).toBe(true)
  for (const path of DATA_PAGES) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/unlock$/)
  }
  await page.screenshot({ path: evidence('R6a-locked-after-restart.png') })

  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.screenshot({ path: evidence('R6b-unlocked-after-restart.png') })

  const after = readVaultMeta(app.dataDir)
  expect(after).toEqual(before)
  writeFileSync(
    evidence('R6-restart.log'),
    [
      'Server stopped and started again on the same data directory.',
      `Data pages redirected to /unlock after restart: ${DATA_PAGES.join(', ')}`,
      'Unlock with the original passphrase succeeded.',
      `vault_meta rows before restart: ${before.length}; identical after restart: true`,
      'This check covers the vault record. The same restart with a profile and requests in place is in proving-slice.spec.ts (R6-restart-with-data.log).',
      '',
    ].join('\n')
  )
})

test('R7: a foreign Host gets 403, and a POST with a foreign Origin gets 403', async () => {
  const goodHost = `${HOST}:${PORT}`
  const cases: Array<{
    name: string
    method: string
    path: string
    headers: Record<string, string>
    expected: number
  }> = [
    { name: 'control: GET with the real Host', method: 'GET', path: '/unlock', headers: { Host: goodHost }, expected: 200 },
    { name: 'GET with Host: evil.example', method: 'GET', path: '/unlock', headers: { Host: 'evil.example' }, expected: 403 },
    { name: 'GET with Host: evil.example:3917', method: 'GET', path: '/unlock', headers: { Host: `evil.example:${PORT}` }, expected: 403 },
    { name: 'GET with Host: localhost.evil.example', method: 'GET', path: '/', headers: { Host: 'localhost.evil.example' }, expected: 403 },
    { name: 'GET a static asset path with Host: evil.example', method: 'GET', path: '/favicon.ico', headers: { Host: 'evil.example' }, expected: 403 },
    { name: 'POST with a foreign Origin', method: 'POST', path: '/unlock', headers: { Host: goodHost, Origin: 'https://evil.example' }, expected: 403 },
    { name: 'POST with Origin: null', method: 'POST', path: '/unlock', headers: { Host: goodHost, Origin: 'null' }, expected: 403 },
    { name: 'POST with the same host on another port as Origin', method: 'POST', path: '/unlock', headers: { Host: goodHost, Origin: `http://${HOST}:1` }, expected: 403 },
  ]

  const lines: string[] = []
  for (const item of cases) {
    const response = await rawRequest(item.method, item.path, item.headers)
    lines.push(`${response.status}  expected ${item.expected}  ${item.name}  ${JSON.stringify(item.headers)}`)
    expect(response.status, item.name).toBe(item.expected)
    if (item.expected === 403) expect(response.body).toBe('Forbidden')
  }

  // Control: a POST whose Origin matches the Host is not stopped by the guard.
  const sameOrigin = await rawRequest('POST', '/unlock', { Host: goodHost, Origin: `http://${goodHost}` })
  lines.push(`${sameOrigin.status}  expected not 403  control: POST with a matching Origin`)
  expect(sameOrigin.status).not.toBe(403)

  writeFileSync(evidence('R7-host-origin-guard.log'), lines.join('\n') + '\n')
})

test('the server log and the database file hold no secrets', async () => {
  const log = readFileSync(app.logPath, 'utf8')
  const database = readFileSync(join(app.dataDir, 'remove-me.db'))
  expect(existsSync(join(app.dataDir, 'remove-me.db'))).toBe(true)

  for (const secret of [PASSPHRASE, recoveryKey, recoveryKey.replaceAll('-', '')]) {
    expect(secret.length).toBeGreaterThan(0)
    expect(log.includes(secret)).toBe(false)
    expect(database.includes(Buffer.from(secret, 'utf8'))).toBe(false)
    expect(database.includes(Buffer.from(secret, 'utf16le'))).toBe(false)
  }
})
