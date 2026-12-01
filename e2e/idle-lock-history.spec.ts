/**
 * M1 fix round, finding I2: once the vault has locked for this browser, the
 * Back and Forward buttons and a tab left open must not show vault data
 * until the user unlocks again.
 *
 * The verifier's reproduction: visit /profile and a letter through the
 * navigation links (no page loads), wait past the idle limit, click another
 * link (the server answers with a redirect to /unlock), then press Back: the
 * letter and the profile came back from the browser's memory of the earlier
 * screens, without a request and without unlocking.
 *
 * Uses its own server with the idle limit shortened to a few seconds. The
 * vault, the persona's profile and one letter are made once, before the
 * tests; each test then unlocks in a browser of its own. Only the fake
 * persona is typed in.
 */
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { BASE_URL, PASSPHRASE, PERSONA, evidence, startApp, type AppServer } from './support/app'

const IDLE_SECONDS = 4
const IDLE_MS = IDLE_SECONDS * 1000
const EQUIFAX = 'Equifax Australia Marketing Services'
const REQUEST_URL = /\/requests\/[0-9a-f-]{36}$/
const UNLOCK_URL = /\/unlock$/
const SECRETS = [PERSONA.firstName, PERSONA.lastName, PERSONA.email]
const STATUS_PATH = '/vault/status'

interface WatchedWindow extends Window {
  rmSighting(what: string): Promise<void>
  __rmVisibleSecrets(): string[]
  __rmArmed?: boolean
  __rmArmOnHistory?: boolean
  __rmSameDocument?: boolean
}

let app: AppServer

test.beforeAll(async ({ browser }) => {
  app = await startApp({
    label: 'idle-lock-history',
    env: { REMOVE_ME_IDLE_LOCK_SECONDS: String(IDLE_SECONDS) },
  })

  const context = await browser.newContext({ baseURL: BASE_URL })
  const page = await context.newPage()
  try {
    await page.goto('/setup')
    await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
    await page.getByLabel('Type it again').fill(PASSPHRASE)
    await page.getByRole('button', { name: 'Create vault' }).click()
    await expect(page.getByTestId('recovery-key')).toBeVisible()

    await page.goto('/profile')
    await page.waitForLoadState('networkidle')
    await page.getByLabel('First name').fill(PERSONA.firstName)
    await page.getByLabel('Last name').fill(PERSONA.lastName)
    await page.getByLabel('Contact email').fill(PERSONA.email)
    await page.getByLabel('State or territory').selectOption({ label: PERSONA.state })
    await page.getByRole('button', { name: 'Save profile' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Profile saved.' })).toBeVisible()

    await page.goto('/brokers')
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: `Prepare request for ${EQUIFAX}` }).click()
    await expect(page).toHaveURL(REQUEST_URL)
  } finally {
    await context.close()
  }
})

test.afterAll(async () => {
  await app?.stop()
})

/**
 * Watches every document of this browser for the persona's details, frame
 * by frame, so that a screen which only flashes them is caught too. Nothing
 * is reported until the watch is armed (see `arm` and `armOnHistory`).
 *
 * @returns the list that collects sightings, as "path: what was visible"
 */
async function watchForVaultData(context: BrowserContext): Promise<string[]> {
  const sightings: string[] = []
  await context.exposeBinding('rmSighting', (_source, what: string) => {
    sightings.push(what)
  })
  await context.addInitScript((secrets: string[]) => {
    const w = window as unknown as WatchedWindow
    const reported = new Set<string>()

    // What a person could read: rendered text, and the content of visible fields.
    w.__rmVisibleSecrets = () => {
      const fields = Array.from(
        document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
      )
      const text = [
        document.body?.innerText ?? '',
        ...fields.filter((field) => field.checkVisibility()).map((field) => field.value),
      ].join('\n')
      return secrets.filter((secret) => text.includes(secret))
    }

    window.addEventListener(
      'popstate',
      () => {
        if (w.__rmArmOnHistory) w.__rmArmed = true
      },
      true
    )

    const tick = () => {
      if (w.__rmArmed) {
        const found = w.__rmVisibleSecrets()
        const what = `${location.pathname}: ${found.join(', ')}`
        if (found.length > 0 && !reported.has(what)) {
          reported.add(what)
          void w.rmSighting(what)
        }
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, SECRETS)
  return sightings
}

/** From now on, in this document and every later one, a sighting is a failure. */
async function arm(page: Page): Promise<void> {
  const setFlag = () => {
    ;(window as unknown as WatchedWindow).__rmArmed = true
  }
  await page.context().addInitScript(setFlag)
  // The page may be between two documents at this moment.
  await expect(async () => {
    await page.evaluate(setFlag)
  }).toPass()
}

/** Arms the watch at the moment Back or Forward is pressed. */
async function armOnHistory(page: Page): Promise<void> {
  await page.evaluate(() => {
    ;(window as unknown as WatchedWindow).__rmArmOnHistory = true
  })
}

async function personaOnScreen(page: Page): Promise<string[]> {
  let found: string[] = []
  await expect(async () => {
    found = await page.evaluate(() => (window as unknown as WatchedWindow).__rmVisibleSecrets())
  }).toPass()
  return found
}

/** The page is on the unlock screen and shows nothing from the vault. */
async function expectLockedScreen(page: Page, step: string): Promise<void> {
  await expect(page, step).toHaveURL(UNLOCK_URL, { timeout: 5000 })
  await expect(page.getByRole('heading', { name: 'Unlock' }), step).toBeVisible()
  expect(await personaOnScreen(page), step).toEqual([])
}

function nav(page: Page, name: string): Locator {
  return page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true })
}

/**
 * Marks the current document once it is interactive. Links followed from
 * here on are handled inside the page; `expectSameDocument` proves it.
 */
async function markDocument(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => {
    ;(window as unknown as WatchedWindow).__rmSameDocument = true
  })
}

async function expectSameDocument(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => (window as unknown as WatchedWindow).__rmSameDocument === true),
    'every step so far was a link followed inside the page, not a page load'
  ).toBe(true)
}

async function unlock(page: Page): Promise<void> {
  await page.goto('/unlock')
  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await markDocument(page)
}

async function expectProfileShown(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/profile$/)
  await expect(page.getByLabel('First name')).toBeVisible()
  await expect(page.getByLabel('First name')).toHaveValue(PERSONA.firstName)
  await expect(page.getByLabel('Contact email')).toHaveValue(PERSONA.email)
}

/** Opens the persona's letter from the requests list, by links only. */
async function openLetterByLinks(page: Page): Promise<void> {
  await nav(page, 'Requests').click()
  await expect(page).toHaveURL(/\/requests$/)
  await page.getByRole('link', { name: EQUIFAX }).first().click()
  await expect(page).toHaveURL(REQUEST_URL)
  await expect(page.getByLabel('Letter')).toHaveValue(new RegExp(PERSONA.email.replaceAll('.', '\\.')))
}

test('I2: after the idle lock, a link click and then Back and Forward show nothing from the vault', async ({
  context,
  page,
}) => {
  const sightings = await watchForVaultData(context)

  // This tab's own timer is taken out of play (as when the browser has
  // slowed a tab down), so the link click below reaches the server, exactly
  // as in the verifier's reproduction. The server alone decides here.
  await page.route(`**${STATUS_PATH}`, (route) =>
    route.fulfill({ json: { state: 'unlocked', idleRemainingMs: 60 * 60 * 1000 } })
  )

  await unlock(page)

  // Everything from here to the lock is done with links inside the page.
  await nav(page, 'Profile').click()
  await expectProfileShown(page)
  await page.screenshot({ path: evidence('FIX-I2-1a-profile-by-link-while-unlocked.png'), fullPage: true })

  await openLetterByLinks(page)
  expect(await personaOnScreen(page)).toEqual(SECRETS)
  await expectSameDocument(page)
  await page.screenshot({ path: evidence('FIX-I2-1b-letter-by-link-while-unlocked.png'), fullPage: true })

  // No requests for longer than the limit, then another link.
  await page.waitForTimeout(IDLE_MS + 1500)
  await nav(page, 'Dashboard').click()
  await expect(page).toHaveURL(UNLOCK_URL)
  await arm(page)
  await expectLockedScreen(page, 'after the link click')
  await page.screenshot({ path: evidence('FIX-I2-1c-link-click-after-idle-limit.png') })

  for (let press = 1; press <= 5; press++) {
    await page.goBack()
    await expectLockedScreen(page, `Back, press ${press}`)
    await page.screenshot({ path: evidence(`FIX-I2-1d-back-press-${press}.png`) })
  }
  for (let press = 1; press <= 2; press++) {
    await page.goForward()
    await expectLockedScreen(page, `Forward, press ${press}`)
  }
  await page.screenshot({ path: evidence('FIX-I2-1e-forward.png') })

  // The unlock screen is a document of its own: nothing rendered while
  // unlocked is left in this tab's memory.
  expect(
    await page.evaluate(() => (window as unknown as WatchedWindow).__rmSameDocument),
    'the document that showed the vault is gone'
  ).toBeUndefined()
  expect(sightings, 'the persona was on screen after the lock').toEqual([])
})

test('I2: a tab left open on a letter goes to /unlock by itself, and asking for the status does not keep the vault open', async ({
  context,
  page,
}) => {
  const sightings = await watchForVaultData(context)
  await unlock(page)

  await nav(page, 'Profile').click()
  await expectProfileShown(page)
  await openLetterByLinks(page)
  const lastRequest = Date.now()
  await expectSameDocument(page)
  await page.screenshot({ path: evidence('FIX-I2-2a-letter-open-in-tab.png'), fullPage: true })

  // Ask twice on the way. If asking counted as activity, the time left would
  // go back up and the lock below would come late.
  const ask = () =>
    page.evaluate(async (path) => {
      const response = await fetch(path, { cache: 'no-store' })
      return response.ok ? ((await response.json()) as { state: string; idleRemainingMs?: number }) : null
    }, STATUS_PATH)
  await page.waitForTimeout(1200)
  const first = await ask()
  await page.waitForTimeout(1200)
  const second = await ask()
  expect.soft(first?.state, 'status while unlocked').toBe('unlocked')
  expect.soft(second?.state, 'status while unlocked').toBe('unlocked')
  expect.soft(first?.idleRemainingMs ?? 0, 'time left, first answer').toBeLessThanOrEqual(IDLE_MS - 1000)
  expect
    .soft(second?.idleRemainingMs ?? IDLE_MS, 'time left keeps falling')
    .toBeLessThanOrEqual((first?.idleRemainingMs ?? 0) - 1000)

  // Nothing is touched: the tab leaves by itself, soon after the limit.
  await expect(page).toHaveURL(UNLOCK_URL, { timeout: IDLE_MS })
  const took = Date.now() - lastRequest
  expect(took, 'left soon after the idle limit, counted from the last real request').toBeLessThan(IDLE_MS + 1500)
  await arm(page)
  await expectLockedScreen(page, 'left open')
  await page.screenshot({ path: evidence('FIX-I2-2b-tab-left-open-went-to-unlock.png') })

  for (let press = 1; press <= 3; press++) {
    await page.goBack()
    await expectLockedScreen(page, `Back, press ${press}`)
  }
  await page.screenshot({ path: evidence('FIX-I2-2c-back-after-tab-left-open.png') })
  await page.goForward()
  await expectLockedScreen(page, 'Forward')
  expect(sightings, 'the persona was on screen after the lock').toEqual([])

  // It really is locked on the server, and unlocking brings the data back.
  await page.goto('/profile')
  await expect(page).toHaveURL(UNLOCK_URL)
  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goto('/profile')
  await expectProfileShown(page)
  await page.screenshot({ path: evidence('FIX-I2-2d-profile-again-after-unlock.png'), fullPage: true })
})

test('I2: when the session has ended and the tab has not noticed yet, Back alone shows nothing', async ({
  context,
  page,
}) => {
  const sightings = await watchForVaultData(context)
  await unlock(page)

  await nav(page, 'Requests').click()
  await expect(page).toHaveURL(/\/requests$/)
  await nav(page, 'Profile').click()
  await expectProfileShown(page)
  await nav(page, 'Brokers').click()
  await expect(page).toHaveURL(/\/brokers$/)
  await expectSameDocument(page)

  // This browser no longer holds the session (as after a lock it did not
  // see happen). The profile is one press of Back away, in the tab's memory.
  await context.clearCookies()
  await armOnHistory(page)
  await page.goBack()
  await expectLockedScreen(page, 'Back, press 1')
  await page.screenshot({ path: evidence('FIX-I2-3-back-after-session-ended.png') })
  for (let press = 2; press <= 3; press++) {
    await page.goBack()
    await expectLockedScreen(page, `Back, press ${press}`)
  }
  expect(sightings, 'the persona was on screen after the session ended').toEqual([])
})

test('I2: Lock in one tab sends another tab that was left open to /unlock', async ({ context, page }) => {
  const sightings = await watchForVaultData(context)
  await unlock(page)

  const other = await context.newPage()
  await other.goto('/dashboard')
  await markDocument(other)
  await nav(other, 'Profile').click()
  await expectProfileShown(other)
  await expectSameDocument(other)
  await other.screenshot({ path: evidence('FIX-I2-4a-second-tab-shows-profile.png'), fullPage: true })

  await page.getByRole('button', { name: 'Lock', exact: true }).click()
  await expect(page).toHaveURL(UNLOCK_URL)

  // Well inside the idle limit, so it is the lock that moved the tab, not the timer.
  await expect(other).toHaveURL(UNLOCK_URL, { timeout: 2000 })
  await arm(other)
  await expectLockedScreen(other, 'second tab after Lock in the first')
  await other.screenshot({ path: evidence('FIX-I2-4b-second-tab-after-lock-in-first.png') })
  await other.goBack()
  await expectLockedScreen(other, 'second tab, Back')
  expect(sightings, 'the persona was on screen after the lock').toEqual([])
})

test('I2: while the vault is unlocked, Back and Forward still show the earlier screens', async ({ page }) => {
  await unlock(page)
  await nav(page, 'Profile').click()
  await expectProfileShown(page)
  await nav(page, 'Brokers').click()
  await expect(page.getByRole('article', { name: EQUIFAX })).toBeVisible()
  await expectSameDocument(page)

  await page.goBack()
  await expectProfileShown(page)
  await page.goForward()
  await expect(page).toHaveURL(/\/brokers$/)
  await expect(page.getByRole('article', { name: EQUIFAX })).toBeVisible()
  await expectSameDocument(page)
  await page.screenshot({ path: evidence('FIX-I2-5-back-and-forward-while-unlocked.png'), fullPage: true })
})

test('I2: the status check tells a caller without the session nothing', async ({ page, playwright }) => {
  const LOCKED = '{"state":"locked"}'
  const outsider = await playwright.request.newContext({ baseURL: BASE_URL })
  const ask = async (headers?: Record<string, string>) => {
    const response = await outsider.get(STATUS_PATH, { headers })
    return {
      status: response.status(),
      cacheControl: response.headers()['cache-control'],
      body: await response.text(),
    }
  }

  try {
    await unlock(page)
    const holder = await page.evaluate(async (path) => (await fetch(path)).json(), STATUS_PATH)
    expect(holder.state).toBe('unlocked')

    // Unlocked for the browser above; the outsider cannot tell.
    const whileUnlocked = await ask()
    expect(whileUnlocked).toEqual({ status: 200, cacheControl: 'no-store', body: LOCKED })
    expect(await ask({ cookie: `rm_session=${'A'.repeat(43)}` })).toEqual(whileUnlocked)

    await page.getByRole('button', { name: 'Lock', exact: true }).click()
    await expect(page).toHaveURL(UNLOCK_URL)
    expect(await ask(), 'the same answer once locked').toEqual(whileUnlocked)
  } finally {
    await outsider.dispose()
  }
})
