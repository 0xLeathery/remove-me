/**
 * M4, A4 item 9, in the browser: both recipient notices, with the made-up
 * broker of `test-fixtures/registry/` (never a real company).
 *
 * - A draft letter by post, and a complaint (to a request sent by email)
 *   that has not been sent, are prepared with the entry's addresses.
 * - The entry's email address and postal address then change in the
 *   registry the server reads (a copy in the system's temporary folder;
 *   the project's registry and the build are never changed), and the
 *   server is restarted so that it reads it again.
 * - The draft's page and the complaint's page each show both addresses,
 *   and "Use the current details" puts the registry's on them.
 *
 * One made-up person. Nothing is sent to anyone: the test only records
 * that a request was sent and refused. Nothing here contacts any other site.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, FIXTURE_BROKER, M4_EVIDENCE_DIR, PASSPHRASE, m4Evidence, startApp, type AppServer } from './support/app'
import { completeOnboarding, prepareComplaint, prepareRequest, recordReply, sendRequest, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const BROKER = FIXTURE_BROKER.name
const OLD_POST = 'Example Data Pty Ltd\n1 Example Road\nLondon EC1A 1AA\nUnited Kingdom'
const NEW_POST = 'Example Data Pty Ltd\nPO Box 99\nLondon EC1A 9ZZ\nUnited Kingdom'
/** Made up, under `example.test` like the rest of the fixture. */
const NEW_EMAIL = 'privacy-office@example.test'
const REASON = 'You refused without saying why.'

let app: AppServer
let context: BrowserContext
let page: Page
const outside: string[] = []
const lines: string[] = []
let draftUrl = ''
let complaintUrl = ''

async function unlock(): Promise<void> {
  await page.goto('/unlock')
  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'recipient-notices', evidenceDir: M4_EVIDENCE_DIR, fixtureBrokers: true })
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

test('a draft letter and an unsent complaint are prepared with the entry’s addresses', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'minimal')

  // A draft letter by post.
  draftUrl = await prepareRequest(page, BROKER, { kind: /^Stop direct marketing/, channel: /^By post/ })
  await expect(page.getByTestId('postal-address')).toHaveText(OLD_POST)
  await expect(page.locator('#body')).toHaveValue(new RegExp(OLD_POST.replaceAll('\n', '\\n')))
  await expect(page.getByTestId('recipient-changed')).toHaveCount(0)

  // A request by email, sent and refused, and a complaint about it, not sent.
  const sent = await sendRequest(page, BROKER, { kind: /^Give access/, channel: /^By email/ }, 5)
  await page.goto(sent.url)
  await recordReply(page, 'They refused', { daysAgo: 1 })
  await prepareComplaint(page, BROKER, REASON)
  complaintUrl = page.url()
  await expect(page.getByTestId('recipient-email')).toHaveText(FIXTURE_BROKER.email)
  await expect(page.getByTestId('recipient-changed')).toHaveCount(0)
  lines.push(
    `A draft "stop direct marketing" letter by post to ${BROKER}, addressed to the entry's postal address (${OLD_POST.replaceAll('\n', ', ')}).`,
    `An "access" request by email, recorded as sent 5 days ago and refused yesterday, with a complaint prepared and not sent, to ${FIXTURE_BROKER.email}.`
  )
})

test('after the registry changes, the draft and the complaint each show both addresses, and take the current ones', async () => {
  // The registry the server reads gives another email address and another postal address.
  expect(app.registryBrokersDir).toBeTruthy()
  const file = join(app.registryBrokersDir!, `${FIXTURE_BROKER.slug}.yaml`)
  const before = readFileSync(file, 'utf8')
  const after = before
    .replace(`address: ${FIXTURE_BROKER.email}`, `address: ${NEW_EMAIL}`)
    .replace('      1 Example Road\n      London EC1A 1AA\n', '      PO Box 99\n      London EC1A 9ZZ\n')
  expect(after).not.toBe(before)
  expect(after).toContain(NEW_EMAIL)
  expect(after).toContain('PO Box 99')
  writeFileSync(file, after)
  await app.restart()
  await unlock()

  // The draft: both postal addresses, and the registry's taken on request.
  await page.goto(draftUrl)
  const draftNotice = page.getByTestId('recipient-changed')
  await expect(draftNotice).toContainText(`The registry now gives a different postal address for ${BROKER}.`)
  await expect(draftNotice.getByTestId('recipient-stored')).toHaveText(OLD_POST)
  await expect(draftNotice.getByTestId('recipient-current')).toHaveText(NEW_POST)
  await page.screenshot({ path: m4Evidence('A4-9j-draft-recipient-changed.png'), fullPage: true })
  await draftNotice.getByRole('button', { name: 'Use the current details' }).click()
  await expect(page.getByTestId('recipient-changed')).toHaveCount(0)
  await expect(page.getByTestId('postal-address')).toHaveText(NEW_POST)
  // The address at the top of the letter, as the template wrote it, is replaced too.
  await expect(page.locator('#body')).toHaveValue(new RegExp(NEW_POST.replaceAll('\n', '\\n')))
  await expect(page.locator('#body')).not.toHaveValue(/1 Example Road/)
  await page.screenshot({ path: m4Evidence('A4-9k-draft-takes-the-current-address.png'), fullPage: true })
  lines.push(
    'The entry then gave another email address and another postal address, and the server was restarted to read the registry again.',
    `The draft's page: "The registry now gives a different postal address for ${BROKER}.", with "This draft has" ${OLD_POST.replaceAll('\n', ', ')} and "The registry has" ${NEW_POST.replaceAll('\n', ', ')}. "Use the current details" put the new address on the draft and at the top of the letter; the notice went.`
  )

  // The complaint: both email addresses, and the registry's taken on request.
  await page.goto(complaintUrl)
  const complaintNotice = page.getByTestId('recipient-changed')
  await expect(complaintNotice).toContainText(`The registry now gives a different email address for ${BROKER}.`)
  await expect(complaintNotice).toContainText('This complaint was prepared with the earlier one.')
  await expect(complaintNotice.getByTestId('recipient-stored')).toHaveText(FIXTURE_BROKER.email)
  await expect(complaintNotice.getByTestId('recipient-current')).toHaveText(NEW_EMAIL)
  await page.screenshot({ path: m4Evidence('A4-9l-complaint-recipient-changed.png'), fullPage: true })
  await complaintNotice.getByRole('button', { name: 'Use the current details' }).click()
  await expect(page.getByTestId('recipient-changed')).toHaveCount(0)
  await expect(page.getByTestId('recipient-email')).toHaveText(NEW_EMAIL)
  await page.screenshot({ path: m4Evidence('A4-9m-complaint-takes-the-current-address.png'), fullPage: true })
  lines.push(
    `The complaint's page: "The registry now gives a different email address for ${BROKER}. This complaint was prepared with the earlier one.", with ${FIXTURE_BROKER.email} and ${NEW_EMAIL}. "Use the current details" made ${NEW_EMAIL} its recipient; the notice went.`
  )

  expect(outside).toEqual([])
  lines.push('The browser asked for nothing outside the app.')
  writeFileSync(m4Evidence('A4-9-recipient-notices.log'), [...lines, ''].join('\n'))
})
