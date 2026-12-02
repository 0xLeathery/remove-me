/**
 * M3c fix round, finding I3: which details a sent letter still carried.
 *
 * Three letters, each written with the former name, the other email, the
 * phone number and the address ticked, each changed by hand and recorded
 * as sent 31 days ago, and each followed by a complaint:
 *
 * - ", Australia" taken off the address line: the address stays on the
 *   record, and the complaint carries it.
 * - The address wrapped over three lines with a comma added, the name
 *   written another way and the contact email's line taken out: the
 *   record keeps the name, the contact email and the address, and the
 *   complaint is offered and signed with the name.
 * - The street line taken out: no address on the record, and none in the
 *   complaint.
 *
 * One server with the registry as shipped. Only the fake persona is typed
 * in. Nothing here contacts a broker or any other site: the last test
 * fails if the browser asked for anything outside the app.
 */
import { writeFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M3C_FIX_EVIDENCE_DIR, PERSONA, m3cFixEvidence, startApp, type AppServer } from './support/app'
import { completeOnboarding, day, iso, prepareComplaint, prepareRequest, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const EQUIFAX = 'Equifax Australia Marketing Services'
const QUANTIUM = 'Quantium'
const COTALITY = 'Cotality Australia (formerly CoreLogic)'

const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'
const PHONE = '+61 491 570 156'
const TICKED = [PERSONA.formerName, PERSONA.oldEmail, PHONE, ADDRESS]
const EVERYTHING = `Name:${FULL_NAME}Former name:${PERSONA.formerName}Email:${PERSONA.email}Other email:${PERSONA.oldEmail}Phone:${PHONE}Address:${ADDRESS}`

let app: AppServer
let context: BrowserContext
let page: Page
/** Every address the browser asked for outside the app. Must stay empty. */
const outside: string[] = []
const log: string[] = []

const letterBox = (target: Page) => target.getByRole('textbox', { name: 'Letter' })

/**
 * Prepares a letter to `broker` with every detail ticked, changes its text
 * with `edit`, records it as sent 31 days ago and opens its page again.
 *
 * @returns the letter as the template wrote it and as it was sent
 */
async function sendEdited(broker: string, edit: (letter: string) => string): Promise<{ written: string; sent: string }> {
  const url = await prepareRequest(page, broker, { disclose: TICKED })
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  await expect(page.getByTestId('disclosed-details')).toHaveText(EVERYTHING)
  const written = await letterBox(page).inputValue()
  const sent = edit(written)
  expect(sent).not.toBe(written)
  await letterBox(page).fill(sent)
  await expect(async () => {
    await page.getByLabel('Date sent').fill(iso(day(-31)), { timeout: 2000 })
    await page.getByRole('button', { name: 'I’ve sent it' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()
  await page.goto(url)
  await expect(page.getByTestId('request-status')).toHaveText('Sent')
  return { written, sent }
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'as-sent', evidenceDir: M3C_FIX_EVIDENCE_DIR })
  context = await browser.newContext({ baseURL: app.baseURL })
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
  await setUpVault(page)
  await completeOnboarding(page, 'full')
})

test.afterAll(async () => {
  writeFileSync(m3cFixEvidence('I3-as-sent.log'), [...log, ''].join('\n'))
  await context?.close()
  await app?.stop()
})

test('I3: “, Australia” taken off the address line leaves the address on the record and in the complaint', async () => {
  const { written, sent } = await sendEdited(QUANTIUM, (letter) =>
    letter.replace(`Address: ${ADDRESS}`, 'Address: 12 Banksia Street, Paddington QLD 4064')
  )
  expect(written).toContain(`Address: ${ADDRESS}\n`)
  expect(sent).not.toContain('4064, Australia')

  await expect(page.getByTestId('disclosed-details')).toHaveText(EVERYTHING)
  await expect(page.getByTestId('sent-letter-body')).toContainText('Address: 12 Banksia Street, Paddington QLD 4064')
  await page.screenshot({ path: m3cFixEvidence('I3a-australia-removed-address-on-record.png'), fullPage: true })

  await prepareComplaint(page, QUANTIUM)
  const complaint = await page.getByLabel('Complaint', { exact: true }).inputValue()
  expect(complaint).toContain(`Address: ${ADDRESS}\n`)
  await page.screenshot({ path: m3cFixEvidence('I3b-australia-removed-complaint-carries-address.png'), fullPage: true })

  log.push(
    `1. ${QUANTIUM}. In the letter, "Address: ${ADDRESS}" was changed by hand to "Address: 12 Banksia Street, Paddington QLD 4064"; recorded as sent 31 days ago.`,
    '   "Details this request disclosed": Name, Former name, Email, Other email, Phone, Address (all six).',
    `   The complaint prepared afterwards carries "Address: ${ADDRESS}".`,
    ''
  )
})

test('I3: an address re-wrapped with a comma added, the name written another way and the email line taken out: all three stay on the record, and the complaint is offered', async () => {
  const { sent } = await sendEdited(EQUIFAX, (letter) =>
    letter
      .replace(`Address: ${ADDRESS}`, 'Address:\n12 Banksia Street,\nPaddington, QLD 4064,\nAustralia')
      .replaceAll(FULL_NAME, 'Z. Quartermaine')
      .replace(`Email: ${PERSONA.email}\n`, '')
  )
  expect(sent).not.toContain(FULL_NAME)
  expect(sent).not.toContain(`Email: ${PERSONA.email}`)

  await expect(page.getByTestId('disclosed-details')).toHaveText(EVERYTHING)
  await page.screenshot({ path: m3cFixEvidence('I3c-name-rewritten-record-keeps-sender.png'), fullPage: true })

  // Before the fix this page offered no complaint, and "Prepare a new request" was refused for good.
  await prepareComplaint(page, EQUIFAX)
  const complaint = await page.getByLabel('Complaint', { exact: true }).inputValue()
  expect(complaint).toContain(`Name: ${FULL_NAME}\n`)
  expect(complaint).toContain(`Email: ${PERSONA.email}\n`)
  expect(complaint).toContain(`Address: ${ADDRESS}\n`)
  await page.screenshot({ path: m3cFixEvidence('I3d-name-rewritten-complaint-prepared.png'), fullPage: true })

  log.push(
    `2. ${EQUIFAX}. By hand: the address wrapped over three lines with a comma added after the suburb ("12 Banksia Street, / Paddington, QLD 4064, / Australia"),`,
    `   "${FULL_NAME}" written "Z. Quartermaine" throughout, and the line "Email: ${PERSONA.email}" deleted; recorded as sent 31 days ago.`,
    '   "Details this request disclosed": all six, the name and the contact email among them.',
    '   The request page offered the complaint; the complaint prepared carries the name, the contact email and the address.',
    ''
  )
})

test('I3: the street line taken out of the address removes the address from the record and from the complaint', async () => {
  const { sent } = await sendEdited(COTALITY, (letter) =>
    letter.replace(`Address: ${ADDRESS}`, 'Address: Paddington QLD 4064, Australia')
  )
  expect(sent).not.toContain('Banksia')

  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Former name:${PERSONA.formerName}Email:${PERSONA.email}Other email:${PERSONA.oldEmail}Phone:${PHONE}`
  )
  await page.screenshot({ path: m3cFixEvidence('I3e-street-line-removed-no-address-on-record.png'), fullPage: true })

  await prepareComplaint(page, COTALITY)
  const complaint = await page.getByLabel('Complaint', { exact: true }).inputValue()
  expect(complaint).not.toMatch(/Address:|Banksia/)
  expect(complaint).toContain(`Phone: ${PHONE}\n`)

  log.push(
    `3. ${COTALITY}. By hand: "Address: ${ADDRESS}" changed to "Address: Paddington QLD 4064, Australia" (the street line gone); recorded as sent 31 days ago.`,
    '   "Details this request disclosed": Name, Former name, Email, Other email, Phone. No address.',
    '   The complaint prepared afterwards has no address in it.',
    ''
  )
})

test('the browser asked for nothing outside the app', async () => {
  expect(outside).toEqual([])
})
