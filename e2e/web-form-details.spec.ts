/**
 * M4 runtime checklist, A-R7: a web-form request whose details changed
 * after the guide was shown cannot be recorded as submitted until the page
 * is reloaded.
 *
 * A web-form request has no letter. What it discloses is what the person
 * copies from the guided page into the broker's form, and it is recorded
 * when they press "I've submitted it". Before M4 that press sealed the
 * profile as it was at that moment: an edit made after the page was shown
 * went into the record though the person never copied it.
 *
 * The made-up broker of `test-fixtures/registry/` (its form's fields are
 * recorded) and the fake persona. The form's link is read, never followed:
 * nothing here contacts any other site.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, FIXTURE_FORMS, M4_EVIDENCE_DIR, PERSONA, m4Evidence, startApp, type AppServer } from './support/app'
import { REQUEST_URL, completeOnboarding, day, iso, openPrepareForm, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const ADDRESS_LINE = '12 Banksia Street, Paddington QLD 4064, Australia'
const NEW_STREET = '14 Banksia Street'
const NEW_ADDRESS_LINE = '14 Banksia Street, Paddington QLD 4064, Australia'
const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const DETAILS_CHANGED =
  'Your details changed after this page was opened, so what it showed is not what would be recorded. Nothing was recorded. Reload the page, check what you entered in their form against the details as they are now, then record it.'

let app: AppServer
let context: BrowserContext
let page: Page
const outside: string[] = []

function requestRow(): { status: string; sent_at: string | null; updated_at: string } {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return db.prepare('SELECT status, sent_at, updated_at FROM requests').get() as { status: string; sent_at: string | null; updated_at: string }
  } finally {
    db.close()
  }
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'web-form-details', evidenceDir: M4_EVIDENCE_DIR, fixtureBrokers: true })
  context = await browser.newContext()
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
  await setUpVault(page)
  await completeOnboarding(page, 'full')
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

test('A-R7: after the address was edited in another tab, “I’ve submitted it” is refused until the guide is reloaded, and the record is what the reloaded guide showed', async () => {
  // The guide, with the address chosen for this request against the form's own fields.
  await openPrepareForm(page, FIXTURE_FORMS.name)
  await page.getByRole('checkbox', { name: ADDRESS_LINE }).check()
  await page.getByRole('button', { name: 'Prepare request' }).click()
  await expect(page).toHaveURL(REQUEST_URL)
  const guideUrl = page.url()
  const field = (label: string) => page.getByTestId('form-field').filter({ hasText: label })
  await expect(field('Street address').getByTestId('field-value')).toHaveText(PERSONA.address.line1)
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Address:${ADDRESS_LINE}Country:Australia`
  )
  const before = requestRow()
  expect(before.status).toBe('draft')

  // In another tab, after the guide was shown, the address is corrected on the profile.
  const other = await context.newPage()
  await other.goto('/profile')
  const addresses = other.getByRole('region', { name: 'Addresses', exact: true })
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  await addresses.getByRole('group', { name: 'Address 1' }).getByLabel('Street address').fill(NEW_STREET)
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  await expect(addresses).toContainText(NEW_ADDRESS_LINE)
  await other.close()
  // The request itself has not changed: only what it would disclose has.
  expect(requestRow()).toEqual(before)

  // The guide still shows the old street. The press is refused, and says why.
  await expect(field('Street address').getByTestId('field-value')).toHaveText(PERSONA.address.line1)
  await page.getByLabel('Date submitted').fill(iso(day(-1)))
  await page.getByRole('button', { name: 'I’ve submitted it' }).click()
  const refusal = page.getByTestId('changed-elsewhere')
  await expect(refusal).toContainText(DETAILS_CHANGED)
  await expect(page).toHaveURL(guideUrl)
  expect(requestRow()).toEqual(before)
  await page.screenshot({ path: m4Evidence('A-R7a-details-changed-press-refused.png'), fullPage: true })

  // Pressing again changes nothing: still refused, still a draft.
  await page.getByRole('button', { name: 'I’ve submitted it' }).click()
  await expect(refusal).toContainText(DETAILS_CHANGED)
  expect(requestRow()).toEqual(before)

  // Reloaded, the guide shows the details as they are now.
  await refusal.getByRole('button', { name: 'Reload the page' }).click()
  await expect(field('Street address').getByTestId('field-value')).toHaveText(NEW_STREET)
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Address:${NEW_ADDRESS_LINE}Country:Australia`
  )
  await page.screenshot({ path: m4Evidence('A-R7b-reloaded-guide-shows-current-details.png'), fullPage: true })

  // Now it is recorded, and the record is that list.
  await expect(async () => {
    await page.getByLabel('Date submitted').fill(iso(day(-1)), { timeout: 2000 })
    await page.getByRole('button', { name: 'I’ve submitted it' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()
  expect(requestRow()).toMatchObject({ status: 'sent', sent_at: iso(day(-1)) })
  await page.goto(guideUrl)
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Address:${NEW_ADDRESS_LINE}Country:Australia`
  )
  await expect(page.getByRole('main')).not.toContainText(PERSONA.address.line1)
  await page.screenshot({ path: m4Evidence('A-R7c-record-is-what-the-reloaded-guide-showed.png'), fullPage: true })

  expect(outside).toEqual([])
  writeFileSync(
    m4Evidence('A-R7-web-form-details-changed.log'),
    [
      `A web-form draft for ${FIXTURE_FORMS.name} (a made-up broker), with an address chosen; its guide showed "Street address: ${PERSONA.address.line1}".`,
      `In another tab the street was changed on the profile to "${NEW_STREET}". The request's own row did not change.`,
      `"I've submitted it" on the guide that was still open: "${DETAILS_CHANGED}" The request stayed a draft, twice.`,
      `"Reload the page": the guide showed "${NEW_STREET}". "I've submitted it" then recorded it, and the request's record lists the address as "${NEW_ADDRESS_LINE}".`,
      '',
    ].join('\n')
  )
})
