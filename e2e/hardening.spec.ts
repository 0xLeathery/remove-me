/**
 * M2 runtime checklist, hardening: A-R5 (response headers, cross-site POST,
 * /healthz) and A-R7 (reload at the recovery-key step), with the startup
 * warning about allowed hosts and a form posted without scripts.
 *
 * One server, in order. No persona data is needed here.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { HOST, PASSPHRASE, PORT, evidence, rawRequest, startApp, type AppServer } from './support/app'

test.describe.configure({ mode: 'serial' })

const GOOD_HOST = `${HOST}:${PORT}`
const RECOVERY_KEY_PATTERN = /^[A-Z2-7]{4}(-[A-Z2-7]{4}){7}$/

let app: AppServer
let context: BrowserContext
let page: Page
/** Content-security-policy violations and failed script loads seen by the page. */
const violations: string[] = []

test.beforeAll(async ({ browser }) => {
  app = await startApp({
    label: 'hardening',
    // One entry that can never match (a URL), and one written with a port.
    env: { REMOVE_ME_ALLOWED_HOSTS: `http://nas.home.arpa, nas.home.arpa:${PORT}` },
  })
  context = await browser.newContext()
  page = await context.newPage()
  page.on('console', (message) => {
    if (/content security policy|refused to/i.test(message.text())) violations.push(message.text())
  })
  page.on('pageerror', (error) => violations.push(`pageerror: ${error.message}`))
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

async function createVault(): Promise<string> {
  await page.goto('/setup')
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await page.getByLabel('Type it again').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Create vault' }).click()
  const key = page.getByTestId('recovery-key')
  await expect(key).toBeVisible()
  return (await key.textContent())?.trim() ?? ''
}

test('A-R5: /healthz answers 200 before setup, says nothing about the vault and creates no database', async () => {
  expect(readdirSync(app.dataDir)).toEqual([])

  const response = await rawRequest('GET', '/healthz', { Host: GOOD_HOST })
  expect(response.status).toBe(200)
  expect(response.body).toBe('{"status":"ok"}')
  expect(response.headers['cache-control']).toBe('no-store')
  // Behind the Host guard like everything else.
  expect((await rawRequest('GET', '/healthz', { Host: 'evil.example' })).status).toBe(403)

  expect(readdirSync(app.dataDir)).toEqual([])
  writeFileSync(
    evidence('A-R5-healthz-before-setup.log'),
    `GET /healthz (no vault) -> ${response.status} ${response.body}\nGET /healthz with Host: evil.example -> 403\nData directory after: ${JSON.stringify(readdirSync(app.dataDir))}\n`
  )
})

test('A-R7: reloading at the recovery-key step shows the "not saved" screen, and its restart option deletes the vault', async () => {
  const firstKey = await createVault()
  expect(firstKey).toMatch(RECOVERY_KEY_PATTERN)
  expect(existsSync(join(app.dataDir, 'remove-me.db'))).toBe(true)
  await page.screenshot({ path: evidence('A-R7a-recovery-key-step.png') })

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your recovery key was not saved' })).toBeVisible()
  await expect(page.getByTestId('recovery-key')).toHaveCount(0)
  expect(await page.content()).not.toContain(firstKey)
  const startAgain = page.getByRole('button', { name: 'Delete this vault and start again' })
  await expect(startAgain).toBeVisible()
  await expect(page.getByRole('button', { name: 'Keep this vault' })).toBeVisible()
  await page.screenshot({ path: evidence('A-R7b-not-saved-screen.png') })

  // A browser without the session is told nothing and offered nothing.
  const stranger = await context.browser()!.newContext()
  const strangerPage = await stranger.newPage()
  await strangerPage.goto('/setup')
  await expect(strangerPage.getByRole('heading', { name: 'Already set up' })).toBeVisible()
  await expect(strangerPage.getByRole('button', { name: 'Delete this vault and start again' })).toHaveCount(0)
  await stranger.close()

  await expect(async () => {
    await startAgain.click({ timeout: 2000 })
    await expect(page.getByRole('heading', { name: 'Choose a passphrase' })).toBeVisible({ timeout: 5000 })
  }).toPass()
  await expect(page).toHaveURL(/\/setup$/)
  expect(readdirSync(app.dataDir)).toEqual([])
  expect((await context.cookies()).find((cookie) => cookie.name === 'rm_session')).toBeUndefined()
  await page.screenshot({ path: evidence('A-R7c-back-at-choose-a-passphrase.png') })

  // Set up again: a new key. This time it is confirmed, and /setup has nothing more to say.
  const secondKey = await createVault()
  expect(secondKey).toMatch(RECOVERY_KEY_PATTERN)
  expect(secondKey).not.toBe(firstKey)
  await expect(async () => {
    await page.getByLabel('I have saved my recovery key').check({ timeout: 2000 })
    await page.getByRole('button', { name: 'Continue' }).click({ timeout: 2000 })
    await expect(page).not.toHaveURL(/\/setup$/, { timeout: 5000 })
  }).toPass()
  await page.goto('/setup')
  await expect(page.getByRole('heading', { name: 'Already set up' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete this vault and start again' })).toHaveCount(0)

  writeFileSync(
    evidence('A-R7-reload-at-recovery-key.log'),
    [
      'Vault created; recovery key shown; page reloaded before "I have saved my recovery key" was ticked.',
      'After reload: heading "Your recovery key was not saved", the key is not in the page, buttons "Delete this vault and start again" and "Keep this vault".',
      'A second browser with no session cookie sees "Already set up" and no delete button.',
      '"Delete this vault and start again": back at "Choose a passphrase", data directory empty, session cookie gone.',
      'Second setup gives a different key; after ticking the box and Continue, /setup shows "Already set up".',
      '',
    ].join('\n')
  )
})

test('A-R5: every kind of response carries the security headers, and none says what runs the server', async () => {
  const targets: Array<{ name: string; path: string; host?: string }> = [
    { name: 'a page behind the vault (redirect)', path: '/dashboard' },
    { name: 'the unlock page', path: '/unlock' },
    { name: 'the setup page', path: '/setup' },
    { name: 'the status route', path: '/vault/status' },
    { name: 'the health check', path: '/healthz' },
    { name: 'a missing page', path: '/no-such-page' },
    { name: 'a refusal (foreign Host)', path: '/unlock', host: 'evil.example' },
  ]

  const lines: string[] = []
  for (const target of targets) {
    const response = await rawRequest('GET', target.path, { Host: target.host ?? GOOD_HOST })
    const policy = String(response.headers['content-security-policy'] ?? '')
    lines.push(
      `${response.status} ${target.path} (${target.name})`,
      `    content-security-policy: ${policy}`,
      `    x-content-type-options: ${response.headers['x-content-type-options']}`,
      `    referrer-policy: ${response.headers['referrer-policy']}`,
      `    x-powered-by: ${response.headers['x-powered-by'] ?? '(absent)'}`
    )
    expect(policy, target.name).toContain("frame-ancestors 'none'")
    expect(policy, target.name).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'(;|$)/)
    expect(policy, target.name).not.toMatch(/script-src[^;]*unsafe/)
    expect(response.headers['x-content-type-options'], target.name).toBe('nosniff')
    expect(response.headers['referrer-policy'], target.name).toBe('no-referrer')
    expect(response.headers['x-powered-by'], target.name).toBeUndefined()
  }

  // A static file gets nosniff too.
  await page.goto('/unlock')
  const script = await page.locator('script[src^="/_next/static/"]').first().getAttribute('src')
  expect(script).toBeTruthy()
  const asset = await rawRequest('GET', script as string, { Host: GOOD_HOST })
  expect(asset.status).toBe(200)
  expect(asset.headers['x-content-type-options']).toBe('nosniff')
  expect(asset.headers['x-powered-by']).toBeUndefined()
  lines.push(`${asset.status} ${script} (a script file)`, `    x-content-type-options: ${asset.headers['x-content-type-options']}`)

  // Two responses never share a nonce.
  const nonce = async () =>
    /'nonce-([^']+)'/.exec(String((await rawRequest('GET', '/unlock', { Host: GOOD_HOST })).headers['content-security-policy']))?.[1]
  expect(await nonce()).not.toBe(await nonce())

  writeFileSync(evidence('A-R5-response-headers.log'), lines.join('\n') + '\n')
})

test('A-R5: the policy does not break the app: scripts run, and an injected script does not', async () => {
  // The vault from A-R7 is unlocked in this browser. Visit the screens and use one.
  for (const path of ['/dashboard', '/brokers', '/requests', '/settings', '/setup']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  }
  await page.goto('/settings')
  // Typing enables the button only if the page's scripts are running.
  const destroy = page.getByRole('button', { name: 'Delete everything' })
  await expect(async () => {
    await page.getByLabel('Type “delete everything” to confirm').fill('delete everything')
    await expect(destroy).toBeEnabled({ timeout: 2000 })
  }).toPass()
  await page.getByLabel('Type “delete everything” to confirm').fill('')
  expect(violations).toEqual([])

  // A script element added without the nonce is refused by the browser.
  const ran = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        document.addEventListener('securitypolicyviolation', () => resolve(false), { once: true })
        const injected = document.createElement('div')
        injected.innerHTML = '<img src="/favicon.ico?x" onload="window.__injected = true">'
        document.body.append(injected)
        setTimeout(() => resolve((window as unknown as { __injected?: boolean }).__injected === true), 1500)
      })
  )
  expect(ran).toBe(false)
  violations.length = 0

  // The page refuses to be framed.
  await page.setContent(`<iframe id="frame" src="http://${GOOD_HOST}/unlock"></iframe>`)
  await page.waitForTimeout(1000)
  const framed = await page.evaluate(() => {
    const frame = document.getElementById('frame') as HTMLIFrameElement
    try {
      return frame.contentDocument?.body?.innerText ?? ''
    } catch {
      return 'blocked'
    }
  })
  expect(framed).not.toContain('Unlock')
  violations.length = 0
  await page.screenshot({ path: evidence('A-R5-framing-refused.png') })
})

test('A-R5: a cross-site POST is refused, with or without an Origin', async () => {
  const cases: Array<{ name: string; headers: Record<string, string>; expected: number | 'not 403' }> = [
    { name: 'POST marked cross-site by the browser, foreign Origin', headers: { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' }, expected: 403 },
    { name: 'POST marked cross-site, no Origin', headers: { 'Sec-Fetch-Site': 'cross-site' }, expected: 403 },
    { name: 'POST marked cross-site, Origin forged to match', headers: { Origin: `http://${GOOD_HOST}`, 'Sec-Fetch-Site': 'cross-site' }, expected: 403 },
    { name: 'POST with a foreign Origin and no Sec-Fetch-Site', headers: { Origin: 'https://evil.example' }, expected: 403 },
    { name: 'POST with the right host but https in the Origin', headers: { Origin: `https://${GOOD_HOST}` }, expected: 403 },
    { name: 'POST with Origin: null and no Sec-Fetch-Site', headers: { Origin: 'null' }, expected: 403 },
    { name: 'POST with Origin: null marked same-site', headers: { Origin: 'null', 'Sec-Fetch-Site': 'same-site' }, expected: 403 },
    { name: 'control: same-origin POST', headers: { Origin: `http://${GOOD_HOST}`, 'Sec-Fetch-Site': 'same-origin' }, expected: 'not 403' },
  ]

  const lines: string[] = []
  for (const item of cases) {
    for (const path of ['/unlock', '/settings', '/vault/activity']) {
      const response = await rawRequest('POST', path, { Host: GOOD_HOST, ...item.headers })
      lines.push(`${response.status}  expected ${item.expected}  POST ${path}  ${item.name}  ${JSON.stringify(item.headers)}`)
      if (item.expected === 'not 403') expect(response.status, `${item.name} ${path}`).not.toBe(403)
      else expect(response.status, `${item.name} ${path}`).toBe(item.expected)
    }
  }

  // From a real page on another origin: the browser's own cross-site POST.
  // `about:blank` with a form is as cross-site as any other site.
  const attacker = await context.newPage()
  await attacker.setContent(
    `<form id="f" method="post" action="http://${GOOD_HOST}/settings"><input name="confirmation" value="delete everything"></form>`
  )
  const [response] = await Promise.all([
    attacker.waitForResponse((r) => r.url().endsWith('/settings') && r.request().method() === 'POST'),
    attacker.evaluate(() => (document.getElementById('f') as HTMLFormElement).submit()),
  ])
  lines.push(`${response.status()}  expected 403  a form on another page posted by the browser to /settings`)
  expect(response.status()).toBe(403)
  await attacker.screenshot({ path: evidence('A-R5-cross-site-post-refused.png') })
  await attacker.close()
  expect(existsSync(join(app.dataDir, 'remove-me.db'))).toBe(true)

  writeFileSync(evidence('A-R5-cross-site-post.log'), lines.join('\n') + '\n')
})

test('a form posted by the browser itself, with scripts off, still works under no-referrer', async ({ browser }) => {
  // Lock first, so the unlock form is what is shown.
  await page.goto('/dashboard')
  await expect(async () => {
    await page.getByRole('button', { name: 'Lock', exact: true }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/unlock$/, { timeout: 3000 })
  }).toPass()

  // No scripts: the browser posts the form natively. `Referrer-Policy:
  // no-referrer` makes it send `Origin: null`, which the guard accepts only
  // because the browser also says `Sec-Fetch-Site: same-origin`.
  const plain = await browser.newContext({ javaScriptEnabled: false })
  const plainPage = await plain.newPage()
  await plainPage.goto('/unlock')
  await plainPage.getByLabel('Passphrase').fill(PASSPHRASE)
  const [posted] = await Promise.all([
    plainPage.waitForRequest((request) => request.method() === 'POST'),
    plainPage.getByRole('button', { name: 'Unlock', exact: true }).click(),
  ])
  await expect(plainPage).not.toHaveURL(/\/unlock$/)
  await expect(plainPage.getByRole('button', { name: 'Lock', exact: true })).toBeVisible()
  const sent = await posted.allHeaders()
  expect(sent['origin']).toBe('null')
  expect(sent['sec-fetch-site']).toBe('same-origin')
  const posts = [`POST ${new URL(posted.url()).pathname}  origin: ${sent['origin']}  sec-fetch-site: ${sent['sec-fetch-site']}`]
  writeFileSync(
    evidence('A2-2-native-form-post-under-no-referrer.log'),
    `Unlock form posted with scripts disabled:\n${posts.join('\n')}\nResult: ${plainPage.url()}\n`
  )
  await plain.close()
})

test('A-R5: /healthz gives the same answer with a locked vault, an unlocked one, and no session', async () => {
  const withoutSession = await rawRequest('GET', '/healthz', { Host: GOOD_HOST })
  const cookies = (await context.cookies()).map((cookie) => `${cookie.name}=${cookie.value}`).join('; ')
  const withStaleSession = await rawRequest('GET', '/healthz', { Host: GOOD_HOST, Cookie: cookies })

  // The no-script browser above unlocked the vault; lock it by restarting.
  await app.restart()
  const locked = await rawRequest('GET', '/healthz', { Host: GOOD_HOST })

  for (const response of [withoutSession, withStaleSession, locked]) {
    expect(response.status).toBe(200)
    expect(response.body).toBe('{"status":"ok"}')
  }
  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])
  writeFileSync(
    evidence('A-R5-healthz.log'),
    [
      `GET /healthz, vault unlocked, no cookie      -> ${withoutSession.status} ${withoutSession.body}`,
      `GET /healthz, vault unlocked, with a cookie  -> ${withStaleSession.status} ${withStaleSession.body}`,
      `GET /healthz, after a restart (locked)       -> ${locked.status} ${locked.body}`,
      `Data directory: ${JSON.stringify(readdirSync(app.dataDir))} (no probe file left behind)`,
      '',
    ].join('\n')
  )
})

test('allowed hosts: an entry with a port is honoured, and one that can never match is reported at startup', async () => {
  expect((await rawRequest('GET', '/unlock', { Host: `nas.home.arpa:${PORT}` })).status).toBe(200)
  expect((await rawRequest('GET', '/unlock', { Host: 'nas.home.arpa:1' })).status).toBe(403)
  expect((await rawRequest('GET', '/unlock', { Host: 'nas.home.arpa' })).status).toBe(403)

  const log = readFileSync(app.logPath, 'utf8')
  expect(log).toContain('REMOVE_ME_ALLOWED_HOSTS: the entry "http://nas.home.arpa" can never match')
  expect(log).not.toContain(`the entry "nas.home.arpa:${PORT}"`)
  writeFileSync(
    evidence('A2-1-allowed-hosts.log'),
    [
      `REMOVE_ME_ALLOWED_HOSTS="http://nas.home.arpa, nas.home.arpa:${PORT}"`,
      `GET /unlock with Host: nas.home.arpa:${PORT} -> 200`,
      'GET /unlock with Host: nas.home.arpa:1 -> 403',
      'GET /unlock with Host: nas.home.arpa -> 403',
      'Server log:',
      ...log.split('\n').filter((line) => line.includes('REMOVE_ME_ALLOWED_HOSTS')),
      '',
    ].join('\n')
  )
})
