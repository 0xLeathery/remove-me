/**
 * M3c runtime checklist, Part A: A-R1 to A-R4, through the real pages.
 *
 * - A-R1: two tabs on one draft. After a save (and after "Write the letter
 *   again") in the first, the second can neither save nor send what it holds.
 * - A-R2: an address taken out of a letter by hand is not on the record of
 *   what the letter disclosed, and not in the complaint prepared later.
 * - A-R3: a complaint that answers a reply cannot be sent once a later
 *   reply is recorded, and its page does not offer it.
 * - A-R4: with the page's scripts held back, the letter box, the reply form
 *   and the outcome box take no typing; once loaded they work; with
 *   JavaScript off the page says the app needs it.
 *
 * A-R5 and A-R6 (the vault and restore) are in `e2e/vault-upkeep.spec.ts`,
 * A-R7 (the registry) in `e2e/registry-kinds.spec.ts`.
 *
 * One server with the registry as shipped. Only the fake persona is typed
 * in. Nothing here contacts a broker or any other site: the last test
 * fails if the browser asked for anything outside the app.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test'
import { BASE_URL, M3C_EVIDENCE_DIR, PERSONA, m3cEvidence, startApp, type AppServer } from './support/app'
import {
  completeOnboarding,
  day,
  iso,
  long,
  prepareComplaint,
  prepareRequest,
  recordReply,
  sendComplaint,
  sendRequest,
  setUpVault,
} from './support/flows'

test.describe.configure({ mode: 'serial' })

const EQUIFAX = 'Equifax Australia Marketing Services'
const QUANTIUM = 'Quantium'
const COTALITY = 'Cotality Australia (formerly CoreLogic)'
const CONTACTOUT = 'ContactOut'
const LUSHA = 'Lusha'
const ZOOMINFO = 'ZoomInfo'

const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const ADDRESS_LINE = '12 Banksia Street, Paddington QLD 4064, Australia'
const PHONE = '+61 491 570 156'
const CHANGED =
  'This request was changed somewhere else (another tab or window) after this page was opened. Nothing was saved here.'

let app: AppServer
let context: BrowserContext
let page: Page
/** Every address the browser asked for outside the app. Must stay empty. */
const outside: string[] = []

function watch(target: BrowserContext): void {
  target.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
}

function query<T>(sql: string, ...params: string[]): T[] {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return db.prepare(sql).all(...params) as T[]
  } finally {
    db.close()
  }
}

/** A request's row and how many events it has: everything a write would change. */
function stored(id: string): string {
  return JSON.stringify([
    query('SELECT status, sent_at, due_at, complaint_sent_at, sealed, updated_at FROM requests WHERE id = ?', id),
    query('SELECT type, occurred_at FROM request_events WHERE request_id = ? ORDER BY rowid', id),
  ])
}

const idOf = (url: string) => url.split('/').pop() ?? ''
const letterBox = (target: Page) => target.getByRole('textbox', { name: 'Letter' })
const changedNotice = (target: Page) => target.getByTestId('changed-elsewhere')

/** Waits until the request page's scripts have taken over, so typing is not lost. */
async function draftReady(target: Page): Promise<void> {
  await expect(target.getByRole('button', { name: 'Save changes' })).toBeEnabled()
}

/** Holds back the page's scripts until `release` is called. */
function holdScripts(target: Page): { release: () => void; done: () => Promise<void> } {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const handler = async (route: Route) => {
    if (route.request().resourceType() === 'script') await held
    await route.continue()
  }
  void target.route('**/_next/static/**', handler)
  return {
    release,
    async done() {
      release()
      // Lets the requests still held go through before the hold is taken off.
      await target.unrouteAll({ behavior: 'wait' })
    },
  }
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'upkeep', evidenceDir: M3C_EVIDENCE_DIR })
  context = await browser.newContext()
  watch(context)
  page = await context.newPage()
  await setUpVault(page)
  await completeOnboarding(page, 'full')
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

test('A-R1: with one draft open in two tabs, a save in the first means the second can neither save nor send what it holds, and nothing is written', async () => {
  const url = await prepareRequest(page, EQUIFAX, { disclose: [ADDRESS_LINE] })
  const id = idOf(url)
  await draftReady(page)

  // The second tab opens the same draft and holds its wording.
  const second = await context.newPage()
  await second.goto(url)
  await draftReady(second)
  const older = await letterBox(second).inputValue()

  // The first tab changes the letter and saves it.
  const newer = `${older}\n\nP.S. Please answer by email, not by post.`
  await letterBox(page).fill(newer)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Changes saved.')).toBeVisible()
  const afterFirstSave = stored(id)

  // The second tab still shows the older letter. Saving it is refused, with a way on.
  await letterBox(second).fill(`${older}\n\nThe second tab’s own sentence.`)
  await second.getByRole('button', { name: 'Save changes' }).click()
  await expect(changedNotice(second)).toContainText(CHANGED)
  await expect(changedNotice(second).getByRole('button', { name: 'Reload the page' })).toBeVisible()
  await expect(second.getByText('Changes saved.')).toHaveCount(0)
  expect(stored(id)).toBe(afterFirstSave)
  await second.screenshot({ path: m3cEvidence('A-R1a-second-tab-save-refused.png'), fullPage: true })

  // So is "I've sent it": the letter it would record is not the one that is stored.
  await second.getByLabel('Date sent').fill(iso(day(-1)))
  await second.getByRole('button', { name: 'I’ve sent it' }).click()
  await expect(changedNotice(second)).toContainText(CHANGED)
  await expect(second).toHaveURL(url)
  expect(stored(id)).toBe(afterFirstSave)
  await second.screenshot({ path: m3cEvidence('A-R1b-second-tab-sent-refused.png'), fullPage: true })

  // The first tab goes on working: its own save moved it to the new version.
  await letterBox(page).fill(`${newer}\nThank you.`)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Changes saved.')).toBeVisible()
  expect(stored(id)).not.toBe(afterFirstSave)
  const afterSecondSave = stored(id)

  // "Reload the page" shows the request as it is now, and from there the second tab can save.
  await changedNotice(second).getByRole('button', { name: 'Reload the page' }).click()
  await draftReady(second)
  await expect(letterBox(second)).toHaveValue(`${newer}\nThank you.`)
  await expect(changedNotice(second)).toHaveCount(0)
  await second.screenshot({ path: m3cEvidence('A-R1c-second-tab-after-reload.png'), fullPage: true })

  writeFileSync(
    m3cEvidence('A-R1-two-tabs-after-a-save.log'),
    [
      `Draft ${id} open in two tabs. The first tab added a sentence and pressed "Save changes": saved.`,
      `The second tab, still holding the older letter, pressed "Save changes": "${CHANGED} ..." with "Reload the page". The row and its events were byte for byte what they were after the first tab's save.`,
      'The second tab pressed "I\'ve sent it": the same message; still a draft; the row and its events unchanged.',
      'The first tab saved again: saved (its own save had given it the new version).',
      'The second tab pressed "Reload the page": it shows the letter as stored, with no message.',
      `Row after the first save and after both refusals: ${afterFirstSave === afterSecondSave ? 'same' : 'unchanged until the first tab saved again'}.`,
      '',
    ].join('\n')
  )
  await second.close()
})

test('A-R1: after "Write the letter again" in the first tab, the second tab can neither save nor send the letter it still holds', async () => {
  const url = await prepareRequest(page, ZOOMINFO, { kind: /^Give access/, disclose: [ADDRESS_LINE] })
  const id = idOf(url)
  await draftReady(page)

  const second = await context.newPage()
  await second.goto(url)
  await draftReady(second)
  const older = await letterBox(second).inputValue()
  expect(older).toContain(`Address: ${ADDRESS_LINE}`)

  // The profile's address changes, and the first tab writes the letter again with it.
  await page.goto('/profile')
  const addresses = page.getByRole('region', { name: 'Addresses', exact: true })
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  await addresses.getByRole('group', { name: 'Address 1' }).getByLabel('Street address').fill('7 Bottlebrush Lane')
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  await expect(addresses.getByRole('listitem').first()).toContainText('7 Bottlebrush Lane')
  await page.goto(url)
  const notice = page.getByTestId('details-changed')
  await notice.getByRole('button', { name: 'Write the letter again with my current details' }).click()
  await notice.getByRole('button', { name: 'Yes, write it again' }).click()
  await expect(notice).toHaveCount(0)
  await expect(letterBox(page)).toHaveValue(/Address: 7 Bottlebrush Lane, Paddington QLD 4064, Australia/)
  const rewritten = stored(id)

  // The second tab holds the letter with the old address. It can neither save it nor record it as sent.
  await second.getByRole('button', { name: 'Save changes' }).click()
  await expect(changedNotice(second)).toContainText(CHANGED)
  expect(stored(id)).toBe(rewritten)
  await second.getByLabel('Date sent').fill(iso(day(-1)))
  await second.getByRole('button', { name: 'I’ve sent it' }).click()
  await expect(changedNotice(second)).toContainText(CHANGED)
  await expect(second).toHaveURL(url)
  expect(stored(id)).toBe(rewritten)
  expect(query<{ status: string }>('SELECT status FROM requests WHERE id = ?', id)[0].status).toBe('draft')
  await second.screenshot({ path: m3cEvidence('A-R1d-second-tab-refused-after-letter-written-again.png'), fullPage: true })

  writeFileSync(
    m3cEvidence('A-R1-two-tabs-after-write-again.log'),
    [
      `Draft ${id} open in two tabs with "Address: ${ADDRESS_LINE}".`,
      'The address on /profile was changed, and the first tab pressed "Write the letter again with my current details": the letter now has 7 Bottlebrush Lane.',
      'The second tab, still showing the letter with 12 Banksia Street, pressed "Save changes" and then "I\'ve sent it": both refused with the "changed somewhere else" message; still a draft; the row and its events byte for byte what the first tab left.',
      '',
    ].join('\n')
  )
  await second.close()

  // Put the address back for the checks that follow.
  await page.goto('/profile')
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  await addresses.getByRole('group', { name: 'Address 1' }).getByLabel('Street address').fill(PERSONA.address.line1)
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  await expect(addresses.getByRole('listitem').first()).toContainText(PERSONA.address.line1)
})

test('A-R2: an address taken out of the letter by hand is not on the record of what was disclosed, and the complaint prepared later carries none', async () => {
  const url = await prepareRequest(page, QUANTIUM, { disclose: [ADDRESS_LINE, PHONE] })
  await draftReady(page)
  const written = await letterBox(page).inputValue()
  expect(written).toContain(`Phone: ${PHONE}\nAddress: ${ADDRESS_LINE}\n`)
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Phone:${PHONE}Address:${ADDRESS_LINE}`
  )
  await page.screenshot({ path: m3cEvidence('A-R2a-letter-with-address.png'), fullPage: true })

  // The person takes the address line out, and sends the letter (31 days ago, so a complaint can follow).
  await letterBox(page).fill(written.replace(`Address: ${ADDRESS_LINE}\n`, ''))
  await expect(async () => {
    await page.getByLabel('Date sent').fill(iso(day(-31)), { timeout: 2000 })
    await page.getByRole('button', { name: 'I’ve sent it' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()

  // The record lists no address. The phone number, which stayed in the letter, is still there.
  await page.goto(url)
  await expect(page.getByTestId('request-status')).toHaveText('Sent')
  await expect(page.getByTestId('disclosed-details')).toHaveText(`Name:${FULL_NAME}Email:${PERSONA.email}Phone:${PHONE}`)
  await expect(page.getByTestId('disclosed-basis')).toContainText(
    'A detail you took out of the letter’s text before you sent it is not listed.'
  )
  await expect(page.getByTestId('sent-letter-body')).not.toContainText('Banksia')
  await page.screenshot({ path: m3cEvidence('A-R2b-record-lists-no-address.png'), fullPage: true })

  // The complaint prepared from that record carries no address either.
  await prepareComplaint(page, QUANTIUM)
  const complaint = await page.getByLabel('Complaint', { exact: true }).inputValue()
  expect(complaint).toContain(`Name: ${FULL_NAME}\nEmail: ${PERSONA.email}\nPhone: ${PHONE}\n\nI am writing to make a privacy complaint`)
  expect(complaint).not.toMatch(/Address:|Banksia|Paddington/)
  await expect(page.getByTestId('disclosed-details')).toHaveText(`Name:${FULL_NAME}Email:${PERSONA.email}Phone:${PHONE}`)
  await expect(page.getByRole('main')).not.toContainText('Banksia')
  await page.screenshot({ path: m3cEvidence('A-R2c-complaint-carries-no-address.png'), fullPage: true })

  // The same rule for the complaint's own list: the phone taken out of the complaint is not on its record.
  await page.getByLabel('Complaint', { exact: true }).fill(complaint.replace(`Phone: ${PHONE}\n`, ''))
  await sendComplaint(page, 0)
  await page.getByRole('link', { name: 'Read the complaint you sent' }).click()
  await expect(page.getByTestId('disclosed-details')).toHaveText(`Name:${FULL_NAME}Email:${PERSONA.email}`)
  await page.screenshot({ path: m3cEvidence('A-R2d-sent-complaint-record.png'), fullPage: true })

  writeFileSync(
    m3cEvidence('A-R2-detail-removed-by-hand.log'),
    [
      `A letter to ${QUANTIUM} was written with the phone number and "Address: ${ADDRESS_LINE}" ticked.`,
      'The address line was deleted from the letter box by hand, and the letter recorded as sent.',
      `"Details this request disclosed": Name, Email, Phone. No address. The letter as sent has no "Banksia" in it.`,
      'The complaint prepared afterwards lists Name, Email and Phone and has no address anywhere in it.',
      'The phone line was then deleted from the complaint by hand and the complaint recorded as sent: "Details this complaint disclosed" is Name and Email.',
      '',
    ].join('\n')
  )
})

test('A-R3: a complaint that answers a reply cannot be sent after a later reply is recorded, and its page does not offer it', async () => {
  const REASON = 'An acknowledgement is not an answer to my request.'
  const request = await sendRequest(page, COTALITY, {}, 40)
  await page.goto(request.url)
  await recordReply(page, 'They acknowledged it', { daysAgo: 35 })
  await prepareComplaint(page, COTALITY, REASON)
  const complaintUrl = page.url()
  const complaintBox = page.getByLabel('Complaint', { exact: true })
  await expect(complaintBox).toHaveValue(new RegExp(`You responded on ${long(day(-35))}, but your response does not resolve my request: ${REASON}`))
  await expect(page.getByRole('button', { name: 'I’ve sent the complaint' })).toBeEnabled()
  await page.screenshot({ path: m3cEvidence('A-R3a-complaint-answers-the-acknowledgement.png'), fullPage: true })

  // A second tab keeps the complaint's page open, as it is now.
  const second = await context.newPage()
  await second.goto(complaintUrl)
  await expect(second.getByRole('button', { name: 'I’ve sent the complaint' })).toBeEnabled()

  // A later reply is recorded on the request.
  await page.goto(request.url)
  await recordReply(page, 'They refused', { daysAgo: 1 })
  await expect(page.getByTestId('complaint-draft-stale')).toContainText('A reply was recorded after it was written.')
  const before = stored(request.id)

  // The complaint's page says so, and no longer offers to record it as sent.
  await page.goto(complaintUrl)
  const stale = page.getByTestId('complaint-stale')
  await expect(stale).toContainText('A reply was recorded after this complaint was written.')
  await expect(stale).toContainText(`You recorded “They refused”, dated ${long(day(-1))}.`)
  await expect(stale).toContainText('This complaint answers an earlier reply')
  await expect(complaintBox).toBeVisible()
  await expect(page.getByRole('button', { name: 'I’ve sent the complaint' })).toHaveCount(0)
  await expect(page.getByLabel('Date sent')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('A-R3b-stale-complaint-not-offered.png'), fullPage: true })

  // The tab that was opened before the reply still shows the button. The server refuses it.
  await second.getByLabel('Date sent').fill(iso(day(0)))
  await second.getByRole('button', { name: 'I’ve sent the complaint' }).click()
  await expect(second.getByRole('alert').filter({ hasText: 'A reply was recorded after this complaint was written' })).toContainText(
    'It cannot be recorded as sent. Discard it and prepare a new one.'
  )
  await expect(second).toHaveURL(complaintUrl)
  expect(stored(request.id)).toBe(before)
  await second.screenshot({ path: m3cEvidence('A-R3c-older-tab-refused-by-the-server.png'), fullPage: true })
  await second.close()

  // Discarded and prepared again, the complaint answers the refusal.
  await stale.getByRole('button', { name: 'Discard it and prepare a new one' }).click()
  await expect(page).toHaveURL(request.url)
  await prepareComplaint(page, COTALITY, REASON)
  await expect(complaintBox).toHaveValue(new RegExp(`You responded on ${long(day(-1))}, but your response does not resolve`))
  await expect(page.getByRole('button', { name: 'I’ve sent the complaint' })).toBeEnabled()

  writeFileSync(
    m3cEvidence('A-R3-stale-complaint.log'),
    [
      `Request ${request.ref} to ${COTALITY}, sent 40 days ago, acknowledged 35 days ago. A complaint was prepared: "You responded on ${long(day(-35))}, but your response does not resolve my request: ...".`,
      `"They refused" was then recorded, dated ${long(day(-1))}.`,
      'The complaint\'s page: "A reply was recorded after this complaint was written. ... This complaint answers an earlier reply ..."; the letter can be read; there is no "Date sent" box and no "I\'ve sent the complaint" button.',
      'A tab opened before the refusal still had the button. Pressing it: "... It cannot be recorded as sent. Discard it and prepare a new one."; the row and its events unchanged.',
      `Discarded and prepared again: "You responded on ${long(day(-1))} ...", and the button is back.`,
      '',
    ].join('\n')
  )
})

test('A-R4: with the scripts held back the letter box, the reply form and the outcome box take no typing; once loaded they work', async () => {
  // A draft letter, a sent request, and a request whose complaint is 31 days old (the OAIC page).
  const draft = await prepareRequest(page, LUSHA, {})
  await draftReady(page)
  const escalating = await sendRequest(page, CONTACTOUT, {}, 80)
  await page.goto(escalating.url)
  await prepareComplaint(page, CONTACTOUT)
  await sendComplaint(page, 31)
  const log: string[] = []

  const slow = await context.newPage()
  try {
    // 1. The letter box.
    let hold = holdScripts(slow)
    await slow.goto(draft, { waitUntil: 'commit' })
    const group = slow.getByRole('group', { name: 'Request: wording and sending' })
    await expect(group).toHaveJSProperty('disabled', true)
    for (const box of [slow.getByLabel('Subject'), letterBox(slow), slow.getByLabel('Date sent')]) await expect(box).toBeDisabled()
    await expect(slow.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    await expect(slow.getByRole('button', { name: 'I’ve sent it' })).toBeDisabled()
    const stored = await letterBox(slow).inputValue()
    await expect(letterBox(slow).fill('Typed before the scripts.', { timeout: 500 })).rejects.toThrow()
    await expect(letterBox(slow)).toHaveValue(stored)
    await slow.screenshot({ path: m3cEvidence('A-R4a-letter-box-off-until-scripts-load.png'), fullPage: true })
    await hold.done()
    await expect(group).toHaveJSProperty('disabled', false)
    await letterBox(slow).fill(`${stored}\n\nTyped once the scripts had loaded.`)
    await slow.getByRole('button', { name: 'Save changes' }).click()
    await expect(slow.getByText('Changes saved.')).toBeVisible()
    await slow.reload()
    await expect(letterBox(slow)).toHaveValue(`${stored}\n\nTyped once the scripts had loaded.`)
    log.push('Letter editor: the group "Request: wording and sending" (subject, letter, date, Save changes, I\'ve sent it) was disabled and took no typing while the scripts were held; once they loaded, a sentence was typed, saved and still there after a reload.')

    // 2. The reply form.
    hold = holdScripts(slow)
    await slow.goto(escalating.url, { waitUntil: 'commit' })
    const reply = slow.getByRole('group', { name: 'Record what happened' })
    await expect(reply).toHaveJSProperty('disabled', true)
    const note = slow.getByLabel('Note (optional)')
    await expect(note).toBeDisabled()
    await expect(slow.getByLabel('Date it happened')).toBeDisabled()
    await expect(reply.getByRole('radio').first()).toBeDisabled()
    await expect(note.fill('Typed before the scripts.', { timeout: 500 })).rejects.toThrow()
    await expect(note).toHaveValue('')
    await slow.screenshot({ path: m3cEvidence('A-R4b-reply-form-off-until-scripts-load.png'), fullPage: true })
    await hold.done()
    await expect(reply).toHaveJSProperty('disabled', false)
    await note.fill('A note typed once the scripts had loaded.')
    await expect(note).toHaveValue('A note typed once the scripts had loaded.')
    await note.fill('')
    log.push('Reply form: the group "Record what happened" (choices, date, note, Record it) was disabled and took no typing while the scripts were held; once they loaded, the note box took a note.')

    // 3. The outcome box on the OAIC page.
    hold = holdScripts(slow)
    await slow.goto(`${escalating.url}/regulator`, { waitUntil: 'commit' })
    const outcome = slow.locator('#outcome')
    await expect(outcome).toBeDisabled()
    await expect(slow.getByRole('button', { name: 'Save the outcome' })).toBeDisabled()
    await expect(slow.getByLabel('Date lodged')).toBeDisabled()
    const suggested = await outcome.inputValue()
    await expect(outcome.fill('Typed before the scripts.', { timeout: 500 })).rejects.toThrow()
    await expect(outcome).toHaveValue(suggested)
    await slow.screenshot({ path: m3cEvidence('A-R4c-outcome-box-off-until-scripts-load.png'), fullPage: true })
    await hold.done()
    await expect(outcome).toBeEnabled()
    await outcome.fill('I want them to stop, and to say so in writing.')
    await slow.getByRole('button', { name: 'Save the outcome' }).click()
    await expect(slow.getByText('Saved.', { exact: true })).toBeVisible()
    await slow.reload()
    await expect(slow.locator('#outcome')).toHaveValue('I want them to stop, and to say so in writing.')
    log.push('OAIC page: the outcome box, "Save the outcome" and the lodging date were disabled and took no typing while the scripts were held; once they loaded, an outcome was typed, saved and still there after a reload.')
  } finally {
    await slow.unrouteAll({ behavior: 'ignoreErrors' })
    await slow.close()
  }

  writeFileSync(m3cEvidence('A-R4-boxes-off-until-scripts-load.log'), [...log, ''].join('\n'))
})

test('A-R4: with JavaScript off, each of those pages says that the app needs JavaScript, and its boxes stay off', async ({ browser }) => {
  const draft = query<{ id: string }>("SELECT id FROM requests WHERE status = 'draft' ORDER BY created_at DESC LIMIT 1")[0].id
  const sent = query<{ id: string }>('SELECT id FROM requests WHERE complaint_sent_at IS NOT NULL ORDER BY sent_at LIMIT 1')[0].id

  // The same session, in a browser with JavaScript turned off.
  const plain = await browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState() })
  watch(plain)
  const still = await plain.newPage()
  try {
    const note = still.getByTestId('needs-javascript')
    const seen: string[] = []
    for (const [path, group, shot] of [
      [`/requests/${draft}`, 'Request: wording and sending', 'A-R4d-no-javascript-letter.png'],
      [`/requests/${sent}`, 'Record what happened', 'A-R4e-no-javascript-reply-form.png'],
      [`/requests/${sent}/regulator`, 'After you have lodged it', 'A-R4f-no-javascript-oaic-page.png'],
    ] as const) {
      await still.goto(path)
      await expect(note.first()).toBeVisible()
      await expect(note.first()).toContainText('This app needs JavaScript.')
      await expect(still.getByRole('group', { name: group })).toHaveJSProperty('disabled', true)
      await still.screenshot({ path: m3cEvidence(shot), fullPage: true })
      seen.push(`${path.replace(/[0-9a-f-]{36}/, '<id>')}: "${(await note.first().innerText()).trim()}"; the group "${group}" is disabled.`)
    }
    // The wizard's first step too (it had the same boxes with no explanation).
    writeFileSync(m3cEvidence('A-R4-no-javascript.log'), ['With JavaScript turned off in the browser (same session):', ...seen, ''].join('\n'))
  } finally {
    await plain.close()
  }
})

test('a request whose stored content cannot be opened says so on its own pages, and the rest of the vault is unaffected', async () => {
  const APOLLO = 'Apollo.io'
  const draftUrl = await prepareRequest(page, APOLLO, {})
  const draftId = idOf(draftUrl)
  const draftRef = (await page.getByTestId('request-ref').innerText()).trim()
  // The request whose complaint was sent 31 days ago, with its complaint and OAIC pages.
  const sent = query<{ id: string; ref_token: string }>(
    'SELECT id, ref_token FROM requests WHERE complaint_sent_at IS NOT NULL ORDER BY sent_at LIMIT 1'
  )[0]
  // Another sent request, which stays as it is.
  const other = query<{ id: string }>(
    'SELECT id FROM requests WHERE complaint_sent_at IS NOT NULL ORDER BY sent_at DESC LIMIT 1'
  )[0]
  expect(other.id).not.toBe(sent.id)

  // Damage the sealed content of two requests in the file, as a bad disk or another program would.
  const file = new DatabaseSync(join(app.dataDir, 'remove-me.db'))
  try {
    for (const id of [draftId, sent.id]) {
      const row = file.prepare('SELECT sealed FROM requests WHERE id = ?').get(id) as { sealed: string }
      const at = row.sealed.length - 20
      const damaged = row.sealed.slice(0, at) + (row.sealed[at] === 'A' ? 'B' : 'A') + row.sealed.slice(at + 1)
      file.prepare('UPDATE requests SET sealed = ? WHERE id = ?').run(damaged, id)
    }
  } finally {
    file.close()
  }
  const logBefore = readFileSync(app.logPath, 'utf8').length

  // The draft: its page says what happened, shows what can still be known, and can still discard it.
  const notice = page.getByTestId('request-unreadable')
  const response = await page.goto(draftUrl)
  expect(response?.status()).toBe(200)
  await expect(notice).toContainText('This request cannot be read.')
  await expect(notice).toContainText('The rest of the vault is not affected.')
  await expect(page.getByRole('heading', { name: `Request to ${APOLLO}`, exact: true })).toBeVisible()
  await expect(page.getByTestId('request-ref')).toHaveText(draftRef)
  await expect(page.getByTestId('request-status')).toHaveText('Draft')
  await expect(page.getByRole('textbox', { name: 'Letter' })).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('A3a-unreadable-draft.png'), fullPage: true })

  // The sent request: the same on its own page, its complaint's and the OAIC page. No bare error page.
  for (const path of ['', '/complaint', '/regulator']) {
    const answer = await page.goto(`/requests/${sent.id}${path}`)
    expect(answer?.status(), path).toBe(200)
    await expect(notice, path).toContainText('This request cannot be read.')
    await expect(page.getByTestId('request-ref'), path).toHaveText(sent.ref_token)
    await expect(page.getByRole('button', { name: 'Discard draft' }), path).toHaveCount(0)
  }
  await page.screenshot({ path: m3cEvidence('A3b-unreadable-sent-request.png'), fullPage: true })

  // The rest of the vault: the lists, another request, the profile.
  await page.goto('/requests')
  await expect(page.locator(`[data-testid="request-row"][data-ref="${draftRef}"]`)).toBeVisible()
  await expect(page.locator(`[data-testid="request-row"][data-ref="${sent.ref_token}"]`)).toBeVisible()
  await page.goto('/dashboard')
  await expect(page.getByRole('main')).toContainText('Needs your attention')
  await page.goto(`/requests/${other.id}`)
  await expect(notice).toHaveCount(0)
  await expect(page.getByTestId('sent-letter-body')).toContainText(FULL_NAME)
  await page.goto('/profile')
  await expect(page.getByRole('main')).toContainText(PERSONA.lastName)

  // A draft that cannot be read can still be thrown away.
  await page.goto(draftUrl)
  await page.getByRole('button', { name: 'Discard draft' }).click()
  await page.getByRole('button', { name: 'Yes, discard it' }).click()
  await expect(page).toHaveURL(/\/requests$/)
  expect(query('SELECT id FROM requests WHERE id = ?', draftId)).toEqual([])

  // Handled, not thrown: the server's log has no error for it.
  const added = readFileSync(app.logPath, 'utf8').slice(logBefore)
  expect(added).not.toMatch(/Error|sealed value|\n\s+at /)

  writeFileSync(
    m3cEvidence('A3-unreadable-request.log'),
    [
      `One character of the sealed content of two requests (${draftRef}, a draft, and ${sent.ref_token}, sent, with a complaint) was changed in the database file.`,
      `/requests/<draft>: 200, "This request cannot be read. ... The rest of the vault is not affected. ...", with its broker, reference and state, and "Discard draft".`,
      '/requests/<sent>, /requests/<sent>/complaint and /requests/<sent>/regulator: 200 with the same notice; nothing to discard.',
      '/requests, /dashboard, another request and /profile open as before.',
      'The unreadable draft was discarded from its page.',
      `Added to the server log meanwhile: ${JSON.stringify(added.trim())}`,
      '',
    ].join('\n')
  )
})

test('nothing in these checks left the app, and the log holds none of what was typed', async () => {
  expect(outside).toEqual([])
  const log = readFileSync(app.logPath, 'utf8')
  for (const secret of [
    PERSONA.lastName,
    PERSONA.email,
    'Banksia',
    'Bottlebrush',
    '491570156',
    'answer by email',
    'own sentence',
    'not an answer to my request',
    'say so in writing',
  ]) {
    expect(log, secret).not.toContain(secret)
  }
  for (const target of context.pages()) expect(target.url()).not.toContain(PERSONA.lastName)
  writeFileSync(
    m3cEvidence('A-no-outside-requests.log'),
    'During A-R1 to A-R4 the browser asked for nothing outside the app, and the server log holds none of the persona or of what was typed.\n'
  )
})
