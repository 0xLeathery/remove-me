/**
 * M4, A4 item 9, in the browser: a vault with eight people, the most it
 * takes, and the screens that say it is full.
 *
 * - Eight people are added through the app's own wizard; the header lists
 *   all eight and switches to the last and the first.
 * - Settings says "8 of 8" and "The vault is full", with no "Add a person".
 * - "Add a person" opened by its address says the vault is full and shows
 *   no wizard.
 * - A second tab that was on "Add a person" while the eighth person was
 *   added elsewhere shows the same, once it has noticed.
 * - Removing one person (with the passphrase) makes room again.
 *
 * Every person is made up: the mailboxes are under `.test`. Nothing is
 * sent to anyone, and nothing here contacts any other site.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M4_EVIDENCE_DIR, PASSPHRASE, PERSONA, m4Evidence, startApp, type AppServer } from './support/app'
import { activePerson, addPerson, completeOnboarding, personList, setUpVault, switchPerson, type WizardPerson } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

/** Seven more people of a made-up household, after `PERSONA`. Only the name, the state and the mailbox are typed. */
const MORE: WizardPerson[] = ['Amaranth', 'Bartholomew', 'Clementine', 'Dashiell', 'Evangeline', 'Florian', 'Gwendolyn'].map(
  (firstName) => ({
    firstName,
    lastName: 'Quartermaine',
    email: `${firstName.toLowerCase()}.q@example.test`,
    mobile: '0491 570 159',
    address: { line1: '12 Banksia Street', locality: 'Paddington', region: 'QLD', postcode: '4064' },
    state: 'Queensland',
  })
)
const EVERYONE = [PERSONA.firstName, ...MORE.map((person) => person.firstName)]
const FULL_SETTINGS = 'The vault is full. Remove a person before adding another.'
const FULL_PAGE = 'This vault already holds 8 people, which is the most it takes. To add someone, first remove a person from their Profile page.'

let app: AppServer
let context: BrowserContext
let page: Page
const outside: string[] = []
const lines: string[] = []

function profileCount(): number {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return Number(db.prepare('SELECT COUNT(*) AS held FROM profiles').get()?.held)
  } finally {
    db.close()
  }
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'household-full', evidenceDir: M4_EVIDENCE_DIR })
  context = await browser.newContext()
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

test('eight people: the header lists and switches all of them, and Settings, “Add a person” and a second tab say the vault is full', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'minimal')
  for (const person of MORE.slice(0, -1)) await addPerson(page, person, 'minimal')
  expect(profileCount()).toBe(7)

  // Seven people: there is room for one more.
  await page.goto('/settings')
  await expect(page.getByTestId('people-count')).toHaveText('7 of 8.')
  await expect(page.getByRole('link', { name: 'Add a person' })).toBeVisible()

  // A second tab opens "Add a person" while there is still room, and is left there.
  const other = await context.newPage()
  await other.goto('/people/new')
  await expect(other.getByRole('heading', { name: 'Your name', exact: true })).toBeVisible()
  await expect(other.getByTestId('people-full')).toHaveCount(0)

  // The eighth person is added in the first tab.
  const last = MORE.at(-1)!
  await addPerson(page, last, 'minimal')
  expect(profileCount()).toBe(8)
  await expect(activePerson(page)).toHaveText(last.firstName)
  await expect(personList(page).locator('option')).toHaveText(EVERYONE)
  lines.push(`Eight people were added through the wizard: ${EVERYONE.join(', ')}. The header's list names all eight, in the order they were added.`)

  // Settings: full, and no way to add a ninth.
  await page.goto('/settings')
  await expect(page.getByTestId('people-row')).toHaveCount(8)
  await expect(page.getByTestId('people-count')).toHaveText('8 of 8.')
  await expect(page.getByText(FULL_SETTINGS)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add a person' })).toHaveCount(0)
  await page.screenshot({ path: m4Evidence('A4-9c-eight-people-settings-says-full.png'), fullPage: true })
  lines.push(`Settings: eight rows, "8 of 8.", "${FULL_SETTINGS}", and no "Add a person" link.`)

  // "Add a person" by its address: it says so and shows no wizard.
  await page.goto('/people/new')
  await expect(page.getByTestId('people-full')).toHaveText(FULL_PAGE)
  await expect(page.getByRole('heading', { name: 'Your name', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('First name')).toHaveCount(0)
  await page.screenshot({ path: m4Evidence('A4-9d-add-a-person-says-full.png'), fullPage: true })
  lines.push(`/people/new: "${FULL_PAGE}", with no wizard.`)

  // The tab left on the wizard notices that the session moved on, reads itself again, and is full too.
  await expect(other.getByTestId('people-full')).toHaveText(FULL_PAGE, { timeout: 30_000 })
  await expect(other.getByLabel('First name')).toHaveCount(0)
  await other.screenshot({ path: m4Evidence('A4-9e-second-tab-on-add-a-person-says-full.png'), fullPage: true })
  await other.close()
  expect(profileCount()).toBe(8)
  lines.push('A second tab that was on "Add a person" (with the wizard) while the eighth person was added reloaded itself and showed the same "full" text, with no wizard. Still eight people.')

  // The header switches to the last and to the first of the eight.
  await switchPerson(page, EVERYONE[0])
  await page.goto('/profile')
  await expect(page.getByTestId('profile-name')).toHaveText(`${PERSONA.firstName} ${PERSONA.lastName}`)
  await switchPerson(page, last.firstName)
  await expect(page).toHaveURL(/\/profile$/)
  await expect(page.getByTestId('profile-name')).toHaveText(`${last.firstName} ${last.lastName}`)

  // Removing one makes room again.
  const remove = page.getByTestId('remove-person')
  await remove.getByLabel(`Type “${last.firstName}” to confirm`).fill(last.firstName)
  await remove.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await remove.getByRole('button', { name: `Remove ${last.firstName}` }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  expect(profileCount()).toBe(7)
  await page.goto('/settings')
  await expect(page.getByTestId('people-count')).toHaveText('7 of 8.')
  await expect(page.getByRole('link', { name: 'Add a person' })).toBeVisible()
  await expect(page.getByText(FULL_SETTINGS)).toHaveCount(0)
  await page.screenshot({ path: m4Evidence('A4-9f-seven-of-eight-after-a-removal.png'), fullPage: true })
  lines.push(`The header switched to ${EVERYONE[0]} and to ${last.firstName}, each with their own profile. ${last.firstName} was removed with the passphrase: Settings says "7 of 8." and offers "Add a person" again.`)

  expect(outside).toEqual([])
  lines.push('The browser asked for nothing outside the app.')
  writeFileSync(m4Evidence('A4-9-eight-people-and-full.log'), [...lines, ''].join('\n'))
})
