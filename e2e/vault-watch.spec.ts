/**
 * M2 runtime checklist A-R6 and the rest of the vault watch work (brief
 * A2 item 8):
 *
 * - with the status route failing, an unlocked tab hides its content, keeps
 *   an unsaved letter edit and shows an error instead of leaving;
 * - toasts are hidden with the page;
 * - the letter editor and the Lock button warn before unsaved edits are lost;
 * - typing for longer than a short idle limit does not lock the vault.
 *
 * Only the fake persona is typed in, and no broker is contacted.
 */
import { writeFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { PERSONA, evidence, startApp, type AppServer } from './support/app'
import { completeOnboarding, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })

const EQUIFAX = 'Equifax Australia Marketing Services'
const REQUEST_URL = /\/requests\/[0-9a-f-]{36}$/
const STATUS = '**/vault/status'
const MARK = ' PS: an edit that has not been saved.'
const UNSAVED_QUESTION = 'You have entries that are not saved. Leave this page and lose them?'

async function prepareLetter(page: Page): Promise<string> {
  await page.goto('/brokers')
  await expect(async () => {
    await page.getByRole('button', { name: `Prepare request for ${EQUIFAX}` }).click({ timeout: 2000 })
    await expect(page).toHaveURL(REQUEST_URL, { timeout: 5000 })
  }).toPass()
  await expect(page.getByLabel('Letter')).toHaveValue(new RegExp(PERSONA.lastName))
  return page.url()
}

/** Makes the watch check now, as it does when the tab comes back to the front. */
async function triggerCheck(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

async function pageIsHidden(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.hasAttribute('data-vault-hidden'))
}

/** The persona's details a person could read on the page right now. */
async function personaOnScreen(page: Page): Promise<string[]> {
  return page.evaluate((secrets) => {
    const fields = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'))
    const text = [
      document.body.innerText,
      ...fields.filter((field) => field.checkVisibility()).map((field) => field.value),
    ].join('\n')
    return secrets.filter((secret) => text.includes(secret))
  }, [PERSONA.firstName, PERSONA.lastName, PERSONA.email] as string[])
}

test.describe('with the usual idle limit', () => {
  let app: AppServer
  let context: BrowserContext
  let page: Page
  let letterUrl = ''
  /** Every address the tab has been at. */
  const visited: string[] = []

  test.beforeAll(async ({ browser }) => {
    app = await startApp({ label: 'vault-watch' })
    context = await browser.newContext()
    page = await context.newPage()
    await setUpVault(page)
    await completeOnboarding(page, 'minimal')
    letterUrl = await prepareLetter(page)
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname)
    })
  })

  test.afterAll(async () => {
    await context?.close()
    await app?.stop()
  })

  test('A-R6: with the status route failing, the tab hides the letter, keeps the unsaved edit and shows an error instead of leaving', async () => {
    await page.goto(letterUrl)
    const letter = page.getByLabel('Letter')
    const original = await letter.inputValue()
    await letter.fill(original + MARK)
    visited.length = 0

    // From now on the status check cannot be reached. Everything else can.
    let attempts = 0
    await page.route(STATUS, (route) => {
      attempts += 1
      return route.abort('connectionrefused')
    })
    const failedAt = Date.now()
    await triggerCheck(page)

    // Hidden at once, while the check is tried again.
    await expect.poll(() => pageIsHidden(page), { timeout: 2000 }).toBe(true)
    await expect(letter).toBeHidden()
    expect(await personaOnScreen(page)).toEqual([])
    const notice = page.getByRole('alertdialog', { name: 'Cannot reach the app' })
    await expect(notice).toHaveCount(0)
    await page.screenshot({ path: evidence('A-R6a-hidden-while-retrying.png'), fullPage: true })

    // After three more tries, about ten seconds on, an error. Not the unlock screen.
    await expect(notice).toBeVisible({ timeout: 20_000 })
    const noticeAfterMs = Date.now() - failedAt
    expect(noticeAfterMs).toBeGreaterThan(7_000)
    expect(noticeAfterMs).toBeLessThan(15_000)
    expect(attempts).toBe(4)
    await expect(notice).toContainText('anything you typed is still here')
    await expect(page).toHaveURL(letterUrl)
    expect(await personaOnScreen(page)).toEqual([])
    await page.screenshot({ path: evidence('A-R6b-error-instead-of-leaving.png'), fullPage: true })

    // It stays put: no trip to /unlock and back, however long this lasts.
    await page.waitForTimeout(3000)
    expect(visited).toEqual([])
    await expect(page).toHaveURL(letterUrl)

    // "Try again" while it still fails changes nothing.
    await notice.getByRole('button', { name: 'Try again' }).click()
    await expect.poll(() => attempts).toBeGreaterThanOrEqual(5)
    await expect(notice).toBeVisible()

    // The status check answers again: the letter comes back with the edit in it.
    await page.unroute(STATUS)
    await notice.getByRole('button', { name: 'Try again' }).click()
    await expect(notice).toHaveCount(0)
    await expect(letter).toBeVisible()
    await expect(letter).toHaveValue(original + MARK)
    expect(await pageIsHidden(page)).toBe(false)
    expect(visited).toEqual([])
    await page.screenshot({ path: evidence('A-R6c-letter-back-with-unsaved-edit.png'), fullPage: true })

    // And the edit can still be saved: the vault was unlocked all along.
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Letter')).toHaveValue(original + MARK)

    writeFileSync(
      evidence('A-R6-status-route-failing.log'),
      [
        `Letter open at ${new URL(letterUrl).pathname}, body edited and not saved.`,
        'GET /vault/status made to fail (connection refused); every other request untouched.',
        'At once: <html data-vault-hidden>, the letter not visible, no persona text on screen, no notice yet.',
        `After ${noticeAfterMs} ms and ${4} attempts (the first and three retries): notice "Cannot reach the app".`,
        'Address unchanged throughout; main-frame navigations while failing: none (no /unlock, no /dashboard).',
        'Status check restored, "Try again": notice gone, letter visible, the unsaved edit still in it; then saved and present after a reload.',
        '',
      ].join('\n')
    )
  })

  test('A-R6: a status answer that is an error page, or too slow, is handled the same way and recovers by itself', async () => {
    await page.goto(letterUrl)
    const letter = page.getByLabel('Letter')
    const saved = await letter.inputValue()
    await letter.fill(saved + ' Second edit.')
    visited.length = 0

    // An error page in place of the answer.
    await page.route(STATUS, (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }))
    await triggerCheck(page)
    await expect.poll(() => pageIsHidden(page), { timeout: 2000 }).toBe(true)
    await expect(letter).toBeHidden()
    await page.unroute(STATUS)
    // The next retry gets a real answer: back without anyone pressing anything.
    await expect(letter).toBeVisible({ timeout: 6000 })
    await expect(letter).toHaveValue(saved + ' Second edit.')

    // An answer that takes longer than the watch waits.
    await page.route(STATUS, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 4000))
      await route.continue().catch(() => {})
    })
    await triggerCheck(page)
    await expect.poll(() => pageIsHidden(page), { timeout: 5000 }).toBe(true)
    await expect(letter).toBeHidden()
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await expect(letter).toBeVisible({ timeout: 8000 })
    await expect(letter).toHaveValue(saved + ' Second edit.')

    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    expect(visited).toEqual([])
    await expect(page).toHaveURL(letterUrl)
  })

  test('a toast is hidden with the page', async () => {
    await page.goto('/profile')
    const name = page.getByRole('region', { name: 'Name', exact: true })
    await name.getByRole('button', { name: 'Edit name' }).click()
    await name.getByLabel('Middle name').fill('Orlando')
    await name.getByRole('button', { name: 'Save name' }).click()
    const toast = page.getByText('Name saved', { exact: true })
    await expect(toast).toBeVisible()

    await page.route(STATUS, (route) => route.abort('connectionrefused'))
    await triggerCheck(page)
    await expect.poll(() => pageIsHidden(page), { timeout: 2000 }).toBe(true)
    // Toasts sit at the end of <body>, outside the screen's own content.
    await expect(toast).toBeHidden()
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
    expect(await page.evaluate(() => document.body.innerText.trim())).toBe('')
    await page.screenshot({ path: evidence('A2-8-toast-hidden-with-the-page.png'), fullPage: true })

    await page.unroute(STATUS)
    await expect(name.getByTestId('profile-name')).toBeVisible({ timeout: 6000 })
    await expect(name.getByTestId('profile-name')).toHaveText('Zebediah Orlando Quartermaine')
  })

  test('the letter editor warns before the page is left with unsaved edits', async () => {
    await page.goto(letterUrl)
    const letter = page.getByLabel('Letter')
    const saved = await letter.inputValue()

    // Nothing edited: leaving asks nothing.
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Requests' }).click()
    await expect(page).toHaveURL(/\/requests$/)
    await page.goto(letterUrl)

    await letter.fill(saved + ' Third edit.')

    // A link inside the app.
    let question = ''
    page.once('dialog', (dialog) => {
      question = dialog.message()
      void dialog.dismiss()
    })
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' }).click()
    await expect.poll(() => question).toBe(UNSAVED_QUESTION)
    await expect(page).toHaveURL(letterUrl)
    await expect(letter).toHaveValue(saved + ' Third edit.')

    // A reload: the browser's own prompt.
    let kind = ''
    page.once('dialog', (dialog) => {
      kind = dialog.type()
      void dialog.dismiss()
    })
    await page.reload({ waitUntil: 'commit', timeout: 3000 }).catch(() => {})
    await expect.poll(() => kind).toBe('beforeunload')
    await expect(letter).toHaveValue(saved + ' Third edit.')

    // The Lock button asks too, and "Cancel" leaves the vault unlocked.
    let lockQuestion = ''
    page.once('dialog', (dialog) => {
      lockQuestion = dialog.message()
      void dialog.dismiss()
    })
    await page.getByRole('button', { name: 'Lock', exact: true }).click()
    await expect.poll(() => lockQuestion).toBe('You have entries that are not saved. Lock and lose them?')
    await expect(page).toHaveURL(letterUrl)
    await expect(letter).toHaveValue(saved + ' Third edit.')
    await page.screenshot({ path: evidence('A2-8-unsaved-letter-edit-kept.png'), fullPage: true })

    // Once saved, leaving asks nothing.
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()
    let asked = false
    const listener = () => {
      asked = true
    }
    page.on('dialog', listener)
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' }).click()
    await expect(page).toHaveURL(/\/dashboard$/)
    page.off('dialog', listener)
    expect(asked).toBe(false)

    writeFileSync(
      evidence('A2-8-unsaved-letter-warning.log'),
      [
        'Letter with no edit: the Requests link was followed without a question.',
        `Letter edited, Dashboard link: asked "${question}"; declined: still on the letter with the edit.`,
        `Letter edited, reload: browser dialog of type "${kind}"; declined: the edit is still there.`,
        `Letter edited, Lock: asked "${lockQuestion}"; declined: still unlocked, on the letter.`,
        'After "Save changes": the Dashboard link was followed without a question.',
        '',
      ].join('\n')
    )
  })
})

test.describe('with a short idle limit', () => {
  const IDLE_SECONDS = 6
  let app: AppServer
  let context: BrowserContext
  let page: Page
  let letterUrl = ''

  test.beforeAll(async ({ browser }) => {
    app = await startApp({
      label: 'vault-watch-short-idle',
      env: { REMOVE_ME_IDLE_LOCK_SECONDS: String(IDLE_SECONDS) },
    })
    context = await browser.newContext()
    page = await context.newPage()
    await setUpVault(page)
    await completeOnboarding(page, 'minimal')
    letterUrl = await prepareLetter(page)
  })

  test.afterAll(async () => {
    await context?.close()
    await app?.stop()
  })

  test('A-R6: typing for longer than the idle limit does not lock the vault', async () => {
    await page.goto(letterUrl)
    const letter = page.getByLabel('Letter')
    const before = await letter.inputValue()

    const pings: number[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/vault/activity') {
        pings.push(Date.now())
      }
    })

    // More than twice the idle limit of typing, one key every 400 ms, saving nothing.
    const typed = ' Typing slowly for longer than the limit.'
    const started = Date.now()
    await letter.focus()
    await page.keyboard.press('Control+End')
    await letter.pressSequentially(typed, { delay: 400 })
    const typedForMs = Date.now() - started
    expect(typedForMs).toBeGreaterThan(IDLE_SECONDS * 2 * 1000)

    // Still on the letter, still unlocked, nothing lost.
    await expect(page).toHaveURL(letterUrl)
    await expect(letter).toBeVisible()
    expect(await letter.inputValue()).toContain(typed.trim())
    expect(await letter.inputValue()).toContain(before.slice(0, 40))

    // The pings were few: one at the first key, then no more often than a third of the limit.
    expect(pings.length).toBeGreaterThanOrEqual(4)
    expect(pings.length).toBeLessThanOrEqual(Math.ceil(typedForMs / 2000) + 1)
    const gaps = pings.slice(2).map((at, index) => at - pings[index + 1])
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(1900)

    // The server agrees: saving works without unlocking again.
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()
    await page.screenshot({ path: evidence('A-R6d-still-unlocked-after-typing-past-the-limit.png'), fullPage: true })

    writeFileSync(
      evidence('A-R6-typing-past-the-idle-limit.log'),
      [
        `Idle limit ${IDLE_SECONDS} s. Typed ${typed.length} characters into the letter over ${typedForMs} ms without saving.`,
        `POST /vault/activity sent ${pings.length} times, at ${pings.map((at) => at - started).join(', ')} ms after the first key.`,
        'Afterwards: still on the letter, the text intact, "Save changes" accepted (the vault never locked).',
        '',
      ].join('\n')
    )
  })

  test('the idle lock still closes the tab once the typing stops, without a prompt holding it open', async () => {
    await page.goto(letterUrl)
    const letter = page.getByLabel('Letter')
    // An edit that is never saved, then nothing.
    await letter.focus()
    await letter.pressSequentially(' x')

    let prompted = false
    page.on('dialog', (dialog) => {
      prompted = true
      void dialog.dismiss()
    })
    await expect(page).toHaveURL(/\/unlock$/, { timeout: (IDLE_SECONDS + 6) * 1000 })
    await expect(page.getByRole('heading', { name: 'Unlock' })).toBeVisible()
    expect(prompted).toBe(false)
    expect(await personaOnScreen(page)).toEqual([])
  })
})
