/**
 * M4 runtime checklist, A-R6: with one person's name row damaged in the
 * file, the other person's pages work and the header says a name cannot be
 * read.
 *
 * Also the other half of the same item: a sealed value that does not open
 * says which kind of thing it was. A damaged detail is "one of this
 * person's details", not "this request cannot be read".
 *
 * The damage is made in the database file itself while the server runs, as
 * a bad disk or another program would make it: one character of one sealed
 * value is changed. Two made-up people; nothing here contacts any other
 * site.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M4_EVIDENCE_DIR, PERSONA, SECOND_PERSONA, VERIFIED_BROKERS, m4Evidence, startApp, type AppServer } from './support/app'
import { activePerson, addPerson, completeOnboarding, personList, prepareRequest, setUpVault, switchPerson } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const ZEB = PERSONA.firstName
const MARI = SECOND_PERSONA.firstName
const NO_NAME = 'A person whose name cannot be read'
const EQUIFAX = 'Equifax Australia Marketing Services'

let app: AppServer
let context: BrowserContext
let page: Page
let hisDraft = ''
const outside: string[] = []
const lines: string[] = []

/** Changes one character of one sealed value in the file, so that it no longer opens. */
function damage(table: 'profiles' | 'identifiers', where: string, ...params: string[]): string {
  const file = new DatabaseSync(join(app.dataDir, 'remove-me.db'))
  try {
    // The server reads the file while the pages poll; wait for its lock rather than fail.
    file.exec('PRAGMA busy_timeout = 5000')
    const row = file.prepare(`SELECT id, sealed FROM ${table} WHERE ${where}`).get(...params) as { id: string; sealed: string }
    const at = row.sealed.length - 20
    const damaged = row.sealed.slice(0, at) + (row.sealed[at] === 'A' ? 'B' : 'A') + row.sealed.slice(at + 1)
    file.prepare(`UPDATE ${table} SET sealed = ? WHERE id = ?`).run(damaged, row.id)
    return row.id
  } finally {
    file.close()
  }
}

function profileIds(): string[] {
  const file = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return (file.prepare('SELECT id FROM profiles ORDER BY created_at, rowid').all() as { id: string }[]).map((row) => row.id)
  } finally {
    file.close()
  }
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'unreadable-name', evidenceDir: M4_EVIDENCE_DIR })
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

test('A-R6: with Marigold’s name damaged in the file, Zebediah’s pages work and the header says a name cannot be read', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'full')
  hisDraft = await prepareRequest(page, EQUIFAX, {})
  await addPerson(page, SECOND_PERSONA, 'full')
  await switchPerson(page, ZEB)

  const [zebId, mariId] = profileIds()
  expect(damage('profiles', 'id = ?', mariId)).toBe(mariId)
  const logBefore = readFileSync(app.logPath, 'utf8').length

  // Every page of his answers and shows what is his.
  const pages: [string, () => Promise<void>][] = [
    ['/dashboard', async () => expect(page.getByTestId('request-row')).toHaveCount(1)],
    ['/profile', async () => expect(page.getByRole('main')).toContainText(PERSONA.email)],
    ['/brokers', async () => expect(page.getByRole('article')).toHaveCount(VERIFIED_BROKERS)],
    ['/requests', async () => expect(page.getByTestId('request-row')).toHaveCount(1)],
    [new URL(hisDraft).pathname, async () => expect(page.getByRole('textbox', { name: 'Letter' })).toBeVisible()],
    ['/other-actions', async () => expect(page.getByTestId('one-off-action')).toHaveCount(1)],
    ['/settings', async () => expect(page.getByTestId('people-row')).toHaveText([`${ZEB} (shown now)`, NO_NAME])],
    ['/dashboard/everyone', async () => expect(page.getByTestId('everyone-note')).toContainText('all 2 people')],
  ]
  for (const [path, check] of pages) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(200)
    await check()
    // The header names him, and lists the other person as one whose name cannot be read.
    await expect(activePerson(page)).toHaveText(ZEB)
    await expect(personList(page).locator('option')).toHaveText([ZEB, NO_NAME])
  }
  await page.goto('/settings')
  await page.screenshot({ path: m4Evidence('A-R6a-other-persons-pages-work-header-says-a-name-cannot-be-read.png'), fullPage: true })
  lines.push(
    `${MARI}'s row in the profiles table had one character of its sealed name changed in the file. Then, as ${ZEB}:`,
    `${pages.map(([path]) => (path.startsWith('/requests/') ? '/requests/<his draft>' : path)).join(', ')}: each answered 200 with his content; on each the header named “${ZEB}” and its list read “${ZEB}”, “${NO_NAME}”.`,
    `Settings lists “${ZEB} (shown now)” and “${NO_NAME}”.`
  )

  // He can still write: a save on his profile goes through.
  await page.goto('/profile')
  const name = page.getByRole('region', { name: 'Name', exact: true })
  await name.getByRole('button', { name: 'Edit name' }).click()
  await name.getByLabel('Middle name').fill('Bartholomew')
  await name.getByRole('button', { name: 'Save name' }).click()
  await expect(name).toContainText(`${ZEB} Bartholomew ${PERSONA.lastName}`)
  lines.push('A save on his profile (a middle name) went through.')

  // The person whose name cannot be read can be switched to; their pages say what is wrong, and name nobody.
  await page.goto('/dashboard')
  await personList(page).selectOption({ label: NO_NAME })
  await expect(page).toHaveURL(/\/people\/unreadable$/)
  await expect(activePerson(page)).toHaveText(NO_NAME)
  const notice = page.getByTestId('person-unreadable')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This person’s name cannot be read')
  await expect(notice).toContainText('The name stored for this person could not be opened with this vault’s key.')
  await expect(notice).toContainText('The rest of the vault is not affected.')
  await expect(notice).toContainText('Choose another person in the list at the top of the page')
  await expect(page.getByRole('main')).not.toContainText(MARI)
  await page.screenshot({ path: m4Evidence('A-R6b-the-person-whose-name-cannot-be-read.png'), fullPage: true })
  for (const path of ['/profile', '/requests', '/brokers', '/other-actions', '/dashboard']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/people\/unreadable$/)
  }
  // Settings still works for them: the way to a backup, and to deleting everything.
  await page.goto('/settings')
  await expect(page.getByTestId('people-row')).toHaveText([ZEB, `${NO_NAME} (shown now)`])
  await expect(page.getByRole('link', { name: 'Download backup' })).toBeVisible()
  lines.push(
    `Choosing “${NO_NAME}” in the header: every page of theirs leads to /people/unreadable (“This person’s name cannot be read … The rest of the vault is not affected.”), which names nobody. Settings still opens.`
  )

  // And back.
  await switchPerson(page, ZEB)
  await page.goto('/profile')
  await expect(page.getByRole('main')).toContainText(PERSONA.email)

  // Nothing went to the log as a fault, and nothing of either person is in it.
  const added = readFileSync(app.logPath, 'utf8').slice(logBefore)
  expect(added).not.toMatch(/SealedValueError|Could not open the sealed value|\n\s+at /)
  for (const secret of [ZEB, MARI, PERSONA.email, SECOND_PERSONA.email]) expect(added).not.toContain(secret)
  expect(zebId).not.toBe(mariId)
})

test('a damaged detail says that a detail cannot be read, on the profile, on the prepare form and on a request that needs it', async () => {
  const [zebId] = profileIds()
  damage('identifiers', "profile_id = ? AND kind = 'address'", zebId)

  for (const [path, what] of [
    ['/profile', 'his profile'],
    ['/brokers/equifax-marketing-au/prepare', 'the prepare form'],
    [new URL(hisDraft).pathname, 'his draft’s page'],
  ]) {
    const response = await page.goto(path)
    expect(response?.status(), what).toBe(200)
    const notice = page.getByTestId('value-unreadable')
    await expect(notice, what).toHaveAttribute('data-kind', 'detail')
    await expect(page.getByRole('heading', { level: 1 }), what).toHaveText('One of this person’s details cannot be read')
    await expect(notice).toContainText('an address, a phone number, an email address or a former name')
    await expect(notice).toContainText('The rest of the vault is not affected.')
    // It is not reported as a request that cannot be read.
    await expect(page.getByTestId('request-unreadable')).toHaveCount(0)
    await expect(activePerson(page)).toHaveText(ZEB)
  }
  await page.goto('/profile')
  await page.screenshot({ path: m4Evidence('A-R6c-a-damaged-detail-says-a-detail.png'), fullPage: true })

  // Pages that need none of his details still open.
  for (const path of ['/dashboard', '/requests', '/brokers', '/settings']) {
    expect((await page.goto(path))?.status(), path).toBe(200)
    await expect(page.getByTestId('value-unreadable')).toHaveCount(0)
  }
  lines.push(
    `One of ${ZEB}'s addresses was damaged the same way: /profile, the prepare form and his draft's page each say “One of this person’s details cannot be read” (not “This request cannot be read”); the dashboard, the lists and Settings open as usual.`
  )

  expect(outside).toEqual([])
  writeFileSync(m4Evidence('A-R6-unreadable-name-and-detail.log'), [...lines, ''].join('\n'))
})
