/**
 * M4 runtime checklist, A-R4: "Remove this person" needs the vault's secret
 * as well as the first name.
 *
 * - The right first name with a wrong passphrase removes nothing; with the
 *   right passphrase it removes them.
 * - In a session unlocked with the recovery key the form asks for that key,
 *   and takes nothing else.
 *
 * Two made-up people (`PERSONA`, `SECOND_PERSONA`) and a third, also made
 * up, added for the second half. Nothing here contacts any other site.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M4_EVIDENCE_DIR, PASSPHRASE, PERSONA, SECOND_PERSONA, m4Evidence, startApp, type AppServer } from './support/app'
import { activePerson, addPerson, completeOnboarding, personList, setUpVault, switchPerson, type WizardPerson } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const ZEB = PERSONA.firstName
const MARI = SECOND_PERSONA.firstName
/** A third person of the household. Made up: the mailbox is under `.test`, the mobile in the range kept for fiction. */
const THIRD: WizardPerson = {
  firstName: 'Ottoline',
  lastName: 'Quartermaine',
  email: 'ottoline.q@example.test',
  mobile: '0491 570 158',
  address: { line1: '3 Ironbark Road', locality: 'Hobart', region: 'TAS', postcode: '7000' },
  state: 'Tasmania',
}
const WRONG_PASSPHRASE = 'wombat lantern harbour 73'
const WRONG_KEY = 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA'

let app: AppServer
let context: BrowserContext
let page: Page
let recoveryKey = ''
const outside: string[] = []
const log: string[] = []

function query<T>(sql: string, ...params: string[]): T[] {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return db.prepare(sql).all(...params) as T[]
  } finally {
    db.close()
  }
}

/** Every row of every table that holds anything of a person, and the vault's own row. */
function everything(): string {
  return JSON.stringify(
    ['profiles', 'identifiers', 'requests', 'request_events', 'settings', 'vault_meta'].map((table) =>
      query(`SELECT * FROM ${table} ORDER BY 1`)
    )
  )
}

const firstNames = async () => personList(page).locator('option').allTextContents()

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'remove-with-secret', evidenceDir: M4_EVIDENCE_DIR })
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

test('A-R4: the right first name with a wrong passphrase removes nothing; with the right passphrase it removes them', async () => {
  recoveryKey = await setUpVault(page)
  await completeOnboarding(page, 'minimal')
  await addPerson(page, SECOND_PERSONA, 'minimal')
  await expect(activePerson(page)).toHaveText(MARI)

  await page.goto('/profile')
  const remove = page.getByTestId('remove-person')
  const name = remove.getByLabel(`Type “${MARI}” to confirm`)
  const passphrase = remove.getByLabel('Passphrase', { exact: true })
  const button = remove.getByRole('button', { name: `Remove ${MARI}` })
  const error = page.getByTestId('remove-person-error')
  await expect(name).toBeEnabled()
  // The form says what it asks for, and why; there is no recovery key box in this session.
  await expect(remove.getByTestId('remove-secret-asked')).toHaveText(
    'Removing a person asks for the vault’s passphrase again, so that an unlocked screen left open is not enough to do it.'
  )
  await expect(passphrase).toHaveAttribute('type', 'password')
  await expect(remove.getByLabel('Recovery key')).toHaveCount(0)

  const before = everything()

  // Her first name, and a wrong passphrase.
  await name.fill(MARI)
  await passphrase.fill(WRONG_PASSPHRASE)
  await button.click()
  await expect(error).toHaveText('That passphrase is not right. Nobody was removed.')
  expect(everything()).toBe(before)
  // The box is emptied after the answer: the secret is not left in the page.
  await expect(passphrase).toHaveValue('')
  await page.screenshot({ path: m4Evidence('A-R4a-right-name-wrong-passphrase-removes-nothing.png'), fullPage: true })
  log.push(`Unlocked with the passphrase, on ${MARI}'s profile: "${MARI}" with a wrong passphrase → "That passphrase is not right. Nobody was removed."; every row of every table is as it was.`)

  // The recovery key is not the passphrase. (The emptied box is how the page shows that an answer has come.)
  await passphrase.fill(recoveryKey)
  await button.click()
  await expect(passphrase).toHaveValue('')
  await expect(error).toHaveText('That passphrase is not right. Nobody was removed.')
  expect(everything()).toBe(before)

  // No passphrase: the browser will not send the form, and nothing is removed.
  await button.click()
  await expect(passphrase).toBeFocused()
  expect(everything()).toBe(before)
  await expect(activePerson(page)).toHaveText(MARI)

  // The right passphrase with a wrong name removes nothing either.
  await name.fill(ZEB)
  await passphrase.fill(PASSPHRASE)
  await button.click()
  await expect(error).toHaveText('Type their first name to confirm.')
  await expect(passphrase).toHaveValue('')
  expect(everything()).toBe(before)
  log.push(`"${ZEB}" (the other person's name) with the right passphrase → "Type their first name to confirm."; nothing changed.`)

  // Her first name and the right passphrase: she is removed.
  const [zebId, mariId] = query<{ id: string }>('SELECT id FROM profiles ORDER BY created_at, rowid').map((row) => row.id)
  await name.fill(MARI)
  await passphrase.fill(PASSPHRASE)
  await button.click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(activePerson(page)).toHaveText(ZEB)
  await expect(personList(page)).toHaveCount(0)
  expect(query<{ id: string }>('SELECT id FROM profiles').map((row) => row.id)).toEqual([zebId])
  expect(query('SELECT 1 FROM identifiers WHERE profile_id = ?', mariId)).toEqual([])
  await page.screenshot({ path: m4Evidence('A-R4b-right-passphrase-removed.png'), fullPage: true })
  log.push(`"${MARI}" with the right passphrase → removed: the dashboard of ${ZEB}, who is alone in the vault; none of her rows are left.`)
})

test('A-R4: in a session unlocked with the recovery key the form asks for that key, and the passphrase is not what it takes', async () => {
  await addPerson(page, THIRD, 'minimal')

  // The person has forgotten the passphrase: they lock, and get in with the recovery key.
  await expect(async () => {
    await page.getByRole('button', { name: 'Lock', exact: true }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/unlock$/, { timeout: 5000 })
  }).toPass()
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Use your recovery key instead' }).click()
  await page.getByLabel('Recovery key', { exact: true }).fill(recoveryKey)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)

  await switchPerson(page, THIRD.firstName)
  await page.goto('/profile')
  const remove = page.getByTestId('remove-person')
  const name = remove.getByLabel(`Type “${THIRD.firstName}” to confirm`)
  const key = remove.getByLabel('Recovery key', { exact: true })
  const button = remove.getByRole('button', { name: `Remove ${THIRD.firstName}` })
  const error = page.getByTestId('remove-person-error')
  await expect(name).toBeEnabled()
  await expect(remove.getByTestId('remove-secret-asked')).toHaveText(
    'Removing a person asks for the vault’s secret again. You unlocked with your recovery key, so that is what is asked for.'
  )
  await expect(remove.getByLabel('Passphrase')).toHaveCount(0)
  await page.screenshot({ path: m4Evidence('A-R4c-recovery-key-session-asks-for-the-recovery-key.png'), fullPage: true })

  const before = everything()
  // The passphrase, typed where the recovery key is asked for, is not it; nor is another key.
  for (const wrong of [PASSPHRASE, WRONG_KEY]) {
    await name.fill(THIRD.firstName)
    await key.fill(wrong)
    await button.click()
    // The box is emptied when the answer comes: only then is the message this attempt's.
    await expect(key).toHaveValue('')
    await expect(error).toHaveText('That recovery key is not right. Nobody was removed.')
    expect(everything(), wrong === PASSPHRASE ? 'the passphrase' : 'another key').toBe(before)
  }
  log.push(
    `Locked, unlocked with the recovery key, on ${THIRD.firstName}'s profile: the form has a "Recovery key" box and no passphrase box.`,
    'The passphrase typed there, and another recovery key → "That recovery key is not right. Nobody was removed."; nothing changed.'
  )

  await name.fill(THIRD.firstName)
  await key.fill(recoveryKey)
  await button.click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(activePerson(page)).toHaveText(ZEB)
  expect(await firstNames()).toEqual([])
  expect(query('SELECT COUNT(*) AS held FROM profiles')).toEqual([{ held: 1 }])
  await page.screenshot({ path: m4Evidence('A-R4d-recovery-key-removed.png'), fullPage: true })
  log.push(`"${THIRD.firstName}" with the recovery key → removed.`)

  // Neither secret is in the server's log or in an address the browser asked for.
  const serverLog = readFileSync(app.logPath, 'utf8')
  for (const secret of [PASSPHRASE, WRONG_PASSPHRASE, recoveryKey, recoveryKey.replaceAll('-', '')]) {
    expect(serverLog).not.toContain(secret)
  }
  expect(outside).toEqual([])
  log.push('The server log holds neither passphrase and not the recovery key; the browser asked for nothing outside the app.')
  writeFileSync(m4Evidence('A-R4-remove-needs-the-secret.log'), [...log, ''].join('\n'))
})
