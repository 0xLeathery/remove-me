/**
 * M4, A4 item 9, in the browser: two people of one household with the same
 * first name.
 *
 * The app knows people by their profile, never by their name: the header's
 * list switches by profile, each one's pages are their own, and "Remove
 * this person" removes the one whose page it is (with the passphrase), not
 * the other one with that name.
 *
 * Three made-up people: `PERSONA`, `SECOND_PERSONA` (Marigold Quartermaine)
 * and another Marigold. Nothing is sent to anyone, and nothing here
 * contacts any other site.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M4_EVIDENCE_DIR, PASSPHRASE, PERSONA, SECOND_PERSONA, m4Evidence, startApp, type AppServer } from './support/app'
import { activePerson, addPerson, completeOnboarding, personList, setUpVault, switchPerson, type WizardPerson } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const MARI = SECOND_PERSONA.firstName
/** Another Marigold, in another family. Made up: the mailbox is under `.test`, the mobile in the range kept for fiction. */
const NAMESAKE: WizardPerson = {
  firstName: MARI,
  lastName: 'Ashby-Fenwick',
  email: 'marigold.af@example.test',
  mobile: '0491 570 158',
  address: { line1: '3 Ironbark Road', locality: 'Hobart', region: 'TAS', postcode: '7000' },
  state: 'Tasmania',
}

let app: AppServer
let context: BrowserContext
let page: Page
const outside: string[] = []
const lines: string[] = []

function query<T>(sql: string, ...params: string[]): T[] {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return db.prepare(sql).all(...params) as T[]
  } finally {
    db.close()
  }
}

/** Every row the file holds for one profile: the profile itself and its details. */
function rowsOf(profileId: string): string {
  return JSON.stringify([
    query('SELECT * FROM profiles WHERE id = ?', profileId),
    query('SELECT * FROM identifiers WHERE profile_id = ? ORDER BY id', profileId),
  ])
}

/** The profile page shows one person: their full name, their mailbox and their state. */
async function expectProfileOf(person: { firstName: string; lastName: string; email: string }): Promise<void> {
  await page.goto('/profile')
  await expect(activePerson(page)).toHaveText(person.firstName)
  await expect(page.getByTestId('profile-name')).toHaveText(`${person.firstName} ${person.lastName}`)
  await expect(page.getByRole('region', { name: 'Email addresses' })).toContainText(person.email)
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'same-first-name', evidenceDir: M4_EVIDENCE_DIR })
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

test('two people called Marigold: the header switches between them by profile, each sees their own pages, and removal takes the one whose page it is', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'minimal')
  await addPerson(page, SECOND_PERSONA, 'minimal')
  await addPerson(page, NAMESAKE, 'minimal')
  const [zebId, firstId, secondId] = query<{ id: string }>('SELECT id FROM profiles ORDER BY created_at, rowid').map((row) => row.id)

  // The header: three entries, two of them "Marigold", each standing for its own profile.
  const list = personList(page)
  await expect(list.locator('option')).toHaveText([PERSONA.firstName, MARI, MARI])
  expect(await list.locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))).toEqual([
    zebId,
    firstId,
    secondId,
  ])
  // The one added last is shown now.
  await expect(list).toHaveValue(secondId)
  await expectProfileOf(NAMESAKE)
  await page.screenshot({ path: m4Evidence('A4-9g-two-marigolds-the-second-shown.png'), fullPage: true })

  // Switching to the other Marigold by her entry in the list: her own profile, under the same first name.
  await list.selectOption({ index: 1 })
  await expect(list).toHaveValue(firstId)
  await expect(activePerson(page)).toHaveText(MARI)
  await expectProfileOf({ ...SECOND_PERSONA })
  await expect(page.getByRole('region', { name: 'Email addresses' })).not.toContainText(NAMESAKE.email)
  await page.screenshot({ path: m4Evidence('A4-9h-two-marigolds-the-first-shown.png'), fullPage: true })

  // Settings lists both by first name, and says which one is shown now.
  await page.goto('/settings')
  const rows = page.getByTestId('people-row')
  await expect(rows).toHaveText([PERSONA.firstName, `${MARI} (shown now)`, MARI])
  lines.push(
    `Three people: ${PERSONA.firstName}, ${MARI} ${SECOND_PERSONA.lastName} and ${MARI} ${NAMESAKE.lastName}. The header's list reads "${PERSONA.firstName}, ${MARI}, ${MARI}"; each entry's value is its own profile.`,
    `With the second ${MARI} shown, the header says "${MARI}" and the profile is ${MARI} ${NAMESAKE.lastName} (${NAMESAKE.email}). Choosing the first "${MARI}" entry shows ${MARI} ${SECOND_PERSONA.lastName} (${SECOND_PERSONA.email}), and nothing of the other.`,
    `Settings: "${PERSONA.firstName}", "${MARI} (shown now)", "${MARI}".`
  )

  // Remove the Marigold whose page this is (the first), with her first name and the passphrase.
  const namesakeBefore = rowsOf(secondId)
  const zebBefore = rowsOf(zebId)
  await page.goto('/profile')
  await expect(page.getByTestId('profile-name')).toHaveText(`${MARI} ${SECOND_PERSONA.lastName}`)
  const remove = page.getByTestId('remove-person')
  await remove.getByLabel(`Type “${MARI}” to confirm`).fill(MARI)
  await remove.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await remove.getByRole('button', { name: `Remove ${MARI}` }).click()
  await expect(page).toHaveURL(/\/dashboard$/)

  // She is gone; the other Marigold, and every row of hers, is as it was.
  expect(query<{ id: string }>('SELECT id FROM profiles ORDER BY created_at, rowid').map((row) => row.id)).toEqual([zebId, secondId])
  expect(query('SELECT 1 FROM identifiers WHERE profile_id = ?', firstId)).toEqual([])
  expect(rowsOf(secondId)).toBe(namesakeBefore)
  expect(rowsOf(zebId)).toBe(zebBefore)
  await expect(activePerson(page)).toHaveText(PERSONA.firstName)
  await expect(list.locator('option')).toHaveText([PERSONA.firstName, MARI])
  await switchPerson(page, MARI)
  await expectProfileOf(NAMESAKE)
  await page.screenshot({ path: m4Evidence('A4-9i-the-other-marigold-is-left.png'), fullPage: true })
  lines.push(
    `On the first ${MARI}'s profile, "${MARI}" and the passphrase removed her: her profile and details are gone. The other ${MARI}'s rows, and ${PERSONA.firstName}'s, are byte for byte as before. The header now reads "${PERSONA.firstName}, ${MARI}", and that ${MARI} is ${MARI} ${NAMESAKE.lastName}.`
  )

  expect(outside).toEqual([])
  lines.push('The browser asked for nothing outside the app.')
  writeFileSync(m4Evidence('A4-9-same-first-name.log'), [...lines, ''].join('\n'))
})
