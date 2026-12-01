/**
 * M3c runtime checklist, Part B: B-R6, "check again later", through the
 * real pages.
 *
 * A request recorded as done 181 days ago shows "Check {broker} again" on
 * the dashboard. "Prepare a new request" makes a linked request and the
 * reminder goes; "Not needed" on another removes it for good; one done 179
 * days ago shows nothing.
 *
 * One server with the registry as shipped. Only the fake persona is typed
 * in. Nothing here contacts a broker or any other site: the last test
 * fails if the browser asked for anything outside the app.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M3C_EVIDENCE_DIR, PASSPHRASE, m3cEvidence, startApp, type AppServer } from './support/app'
import {
  REQUEST_URL,
  completeOnboarding,
  day,
  iso,
  long,
  prepareRequest,
  recordReply,
  sendRequest,
  setUpVault,
  type SentRequest,
} from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const EQUIFAX = 'Equifax Australia Marketing Services'
const QUANTIUM = 'Quantium'
const COTALITY = 'Cotality Australia (formerly CoreLogic)'
const CONTACTOUT = 'ContactOut'
const LUSHA = 'Lusha'

const ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'
const PHONE = '+61 491 570 156'
const NOTE =
  '“Check again” comes 180 days after a broker said a request was done, because brokers keep collecting and your details can come back. That time is this app’s own choice, not a period set by law.'

let app: AppServer
let context: BrowserContext
let page: Page
/** Every address the browser asked for outside the app. Must stay empty. */
const outside: string[] = []

/** The requests of this file, by what becomes of their reminder. */
const made: Record<'again' | 'notNeeded' | 'early' | 'byHand', SentRequest> = {} as never
let draftRef = ''

function query<T>(sql: string, ...params: string[]): T[] {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return db.prepare(sql).all(...params) as T[]
  } finally {
    db.close()
  }
}

const attentionRows = () => page.getByTestId('attention-row')
const attentionRow = (ref: string) => page.locator(`[data-testid="attention-row"][data-ref="${ref}"]`)
const count = (name: string) => page.getByTestId(`count-${name}`)
const timelineLabels = () => page.getByTestId('timeline-label')
const eventTypes = (id: string) =>
  query<{ type: string }>('SELECT type FROM request_events WHERE request_id = ? ORDER BY created_at, rowid', id).map(
    (event) => event.type
  )

/** Sends a request 200 days ago and records, `doneDaysAgo` days ago, that the broker said it was done. */
async function doneRequest(
  broker: string,
  doneDaysAgo: number,
  choices: Parameters<typeof sendRequest>[2] = {}
): Promise<SentRequest> {
  const request = await sendRequest(page, broker, choices, 200)
  await page.goto(request.url)
  await recordReply(page, 'They say it is done', { daysAgo: doneDaysAgo })
  await expect(page.getByTestId('request-status')).toHaveText('Completed')
  return request
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'recheck', evidenceDir: M3C_EVIDENCE_DIR })
  context = await browser.newContext({ baseURL: app.baseURL })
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

test('B-R6: a request done 181 days ago shows “Check {broker} again”, lowest on the list; one done 179 days ago shows nothing', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'full')

  made.again = await doneRequest(EQUIFAX, 181, { disclose: [ADDRESS, PHONE] })
  made.notNeeded = await doneRequest(QUANTIUM, 181)
  made.early = await doneRequest(COTALITY, 179)
  // A draft, to show where the reminders stand on the list.
  await prepareRequest(page, LUSHA)
  draftRef = (await page.getByTestId('request-ref').innerText()).trim()

  await page.goto('/dashboard')
  // The reminders come after everything else, the longest-due first (both are due since yesterday: by age).
  await expect(attentionRows()).toHaveCount(3)
  expect(await attentionRows().evaluateAll((rows) => rows.map((row) => row.getAttribute('data-reason')))).toEqual([
    'draft',
    'recheck',
    'recheck',
  ])
  await expect(attentionRow(made.again.ref).getByTestId('attention-why')).toHaveText(
    `Check ${EQUIFAX} again: they said it was done on ${long(day(-181))}`
  )
  await expect(attentionRow(made.notNeeded.ref).getByTestId('attention-why')).toHaveText(
    `Check ${QUANTIUM} again: they said it was done on ${long(day(-181))}`
  )
  for (const request of [made.again, made.notNeeded]) {
    await expect(attentionRow(request.ref).getByRole('button', { name: /^Prepare a new request/ })).toBeEnabled()
    await expect(attentionRow(request.ref).getByRole('button', { name: /^Not needed/ })).toBeEnabled()
  }
  // Done 179 days ago: no reminder.
  await expect(attentionRow(made.early.ref)).toHaveCount(0)
  // The 180 days are said to be the app's own choice.
  await expect(page.getByTestId('recheck-note')).toContainText(NOTE)
  // A reminder does not reopen a request: all three still count as finished.
  await expect(count('finished')).toHaveText('3')
  await expect(count('drafts')).toHaveText('1')
  await expect(count('needs-you')).toHaveText('0')
  await page.screenshot({ path: m3cEvidence('B-R6a-dashboard-check-again.png'), fullPage: true })

  // The request's own page: the reminder where it is due, and the day it will come where it is not.
  await page.goto(made.again.url)
  await expect(page.getByTestId('recheck-offer')).toContainText(`Check ${EQUIFAX} again`)
  await expect(page.getByTestId('recheck-offer')).toContainText('this app’s own choice of when to look again, not a period set by law')
  await page.goto(made.early.url)
  await expect(page.getByTestId('recheck-offer')).toHaveCount(0)
  await expect(page.getByTestId('recheck-later')).toContainText(
    `This app will remind you to check ${COTALITY} again after ${long(day(1))}, 180 days after they said it was done.`
  )
  await page.screenshot({ path: m3cEvidence('B-R6b-done-179-days-ago-no-reminder-yet.png'), fullPage: true })

  // Nothing is stored for the reminder: it is worked out from the completion's date.
  expect(eventTypes(made.again.id)).toEqual(['created', 'sent', 'completed'])
  expect(
    query<{ occurred_at: string }>("SELECT occurred_at FROM request_events WHERE type = 'completed' ORDER BY occurred_at")
      .map((event) => event.occurred_at)
  ).toEqual([iso(day(-181)), iso(day(-181)), iso(day(-179))])
})

test('B-R6: “Prepare a new request” makes a linked draft for the same broker, kind and channel, and the reminder goes', async () => {
  await page.goto('/dashboard')
  await attentionRow(made.again.ref).getByRole('button', { name: /^Prepare a new request/ }).click()

  // A normal draft, opened.
  await expect(page).toHaveURL(REQUEST_URL)
  const freshUrl = page.url()
  const freshId = freshUrl.split('/').pop() ?? ''
  expect(freshId).not.toBe(made.again.id)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(EQUIFAX)
  await expect(page.getByTestId('request-status')).toHaveText('Draft')
  const freshRef = (await page.getByTestId('request-ref').innerText()).trim()
  expect(freshRef).not.toBe(made.again.ref)
  // The details the old request carried, and today's date on the letter.
  await expect(page.getByTestId('disclosed-details')).toContainText(ADDRESS)
  await expect(page.getByTestId('disclosed-details')).toContainText(PHONE)
  const letter = page.getByRole('textbox', { name: 'Letter' })
  await expect(letter).toHaveValue(new RegExp(`^${long(day(0))}`))
  await expect(letter).toHaveValue(new RegExp(freshRef))
  await expect(page.getByRole('button', { name: 'I’ve sent it' })).toBeVisible()
  // A draft's page has no timeline yet: it says in text which request it follows.
  await expect(page.getByTestId('request-follows')).toHaveText(
    `You prepared this request to check ${EQUIFAX} again, after request ${made.again.ref}, which they said was done.`
  )
  await expect(page.getByTestId('request-follows').getByRole('link')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('B-R6c-new-request-from-reminder.png'), fullPage: true })

  expect(
    query('SELECT broker_slug, kind, channel, status, parent_request_id FROM requests WHERE id = ?', freshId)
  ).toEqual([
    { broker_slug: 'equifax-marketing-au', kind: 'stop_marketing', channel: 'email', status: 'draft', parent_request_id: made.again.id },
  ])
  expect(
    query('SELECT broker_slug, kind, channel, parent_request_id FROM requests WHERE id = ?', made.again.id)
  ).toEqual([{ broker_slug: 'equifax-marketing-au', kind: 'stop_marketing', channel: 'email', parent_request_id: null }])

  // The old request's timeline says so in plain text, and it has no reminder any more.
  await page.goto(made.again.url)
  await expect(timelineLabels()).toHaveText([
    'You prepared this request',
    'You sent the letter',
    'They said it is done',
    `You prepared a new request to check again: ${freshRef}`,
  ])
  await expect(page.getByTestId('timeline').getByRole('link')).toHaveCount(0)
  await expect(page.getByTestId('recheck-offer')).toHaveCount(0)
  await expect(page.getByTestId('recheck-later')).toHaveCount(0)
  await expect(page.getByTestId('request-status')).toHaveText('Completed')
  await page.screenshot({ path: m3cEvidence('B-R6d-old-request-timeline-linked.png'), fullPage: true })

  // The new request is shown on the dashboard as a draft, and the old one's reminder is gone.
  await page.goto('/dashboard')
  await expect(attentionRow(made.again.ref)).toHaveCount(0)
  await expect(attentionRow(freshRef)).toHaveAttribute('data-reason', 'draft')
  await expect(attentionRow(made.notNeeded.ref)).toHaveAttribute('data-reason', 'recheck')
  await page.screenshot({ path: m3cEvidence('B-R6e-dashboard-after-new-request.png'), fullPage: true })

  // The new request's own timeline names the old one, also once it has been sent.
  await page.goto(freshUrl)
  await expect(timelineLabels()).toHaveCount(0)
  await page.getByLabel('Date sent').fill(iso(day(0)))
  await page.getByRole('button', { name: 'I’ve sent it' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goto(freshUrl)
  await expect(timelineLabels()).toHaveText([
    `You prepared this request, to check again after request ${made.again.ref}`,
    'You sent the letter',
  ])
  await expect(page.getByTestId('timeline').getByRole('link')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('B-R6f-new-request-timeline-linked.png'), fullPage: true })

  // And the old one still gets no reminder, with the new one sent.
  await page.goto('/dashboard')
  await expect(attentionRow(made.again.ref)).toHaveCount(0)
  expect(eventTypes(made.again.id)).toEqual(['created', 'sent', 'completed', 'recheck_prepared'])

  writeFileSync(
    m3cEvidence('B-R6-prepare-a-new-request.log'),
    [
      `${made.again.ref} to ${EQUIFAX} (stop marketing, by email): sent ${long(day(-200))}, recorded as done ${long(day(-181))}. Dashboard: "Check ${EQUIFAX} again: they said it was done on ${long(day(-181))}", after the draft ${draftRef}; ${made.early.ref} (done ${long(day(-179))}) had no row.`,
      `"Prepare a new request" → ${freshRef}, a draft to the same broker, same kind, same channel, with the address and the phone number the old request carried and today’s date on the letter.`,
      `requests.parent_request_id of ${freshRef} = the ID of ${made.again.ref}.`,
      `Timeline of ${made.again.ref}: …, "They said it is done", "You prepared a new request to check again: ${freshRef}" (text, no link). Its state is still Completed and it has no reminder.`,
      `Timeline of ${freshRef}, once sent: "You prepared this request, to check again after request ${made.again.ref}", "You sent the letter" (text, no link).`,
      `Events of ${made.again.ref}: ${JSON.stringify(eventTypes(made.again.id))}.`,
      '',
    ].join('\n')
  )
})

test('B-R6: “Not needed” puts the reminder away for good', async () => {
  await page.goto('/dashboard')
  const before = eventTypes(made.notNeeded.id)
  await attentionRow(made.notNeeded.ref).getByRole('button', { name: /^Not needed/ }).click()
  await expect(attentionRow(made.notNeeded.ref)).toHaveCount(0)
  await expect(page.getByTestId('recheck-note')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('B-R6g-dashboard-after-not-needed.png'), fullPage: true })

  // An event on the request, which stays done.
  expect(eventTypes(made.notNeeded.id)).toEqual([...before, 'recheck_dismissed'])
  expect(query('SELECT status FROM requests WHERE id = ?', made.notNeeded.id)).toEqual([{ status: 'completed' }])
  await page.goto(made.notNeeded.url)
  await expect(page.getByTestId('request-status')).toHaveText('Completed')
  await expect(timelineLabels().last()).toHaveText('You said checking again is not needed')
  await expect(page.getByTestId('recheck-offer')).toHaveCount(0)
  await expect(page.getByTestId('recheck-later')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('B-R6h-not-needed-on-timeline.png'), fullPage: true })

  // It does not come back: not after a reload, and not after a restart and an unlock.
  await page.goto('/dashboard')
  await expect(attentionRow(made.notNeeded.ref)).toHaveCount(0)
  await app.restart()
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/unlock$/)
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByTestId('request-row')).toHaveCount(5)
  await expect(attentionRow(made.notNeeded.ref)).toHaveCount(0)
  await expect(attentionRow(made.again.ref)).toHaveCount(0)
  await expect(attentionRow(made.early.ref)).toHaveCount(0)

  writeFileSync(
    m3cEvidence('B-R6-not-needed.log'),
    [
      `${made.notNeeded.ref} to ${QUANTIUM}: recorded as done ${long(day(-181))}; "Check ${QUANTIUM} again" was on the dashboard.`,
      '"Not needed" → the row went. The request is still Completed; its timeline ends with "You said checking again is not needed".',
      `Events of ${made.notNeeded.ref}: ${JSON.stringify(eventTypes(made.notNeeded.id))}.`,
      'After a reload, and after a restart and an unlock, the dashboard had no reminder for it.',
      `${made.early.ref} to ${COTALITY}, done ${long(day(-179))}: never on the list; its page says the reminder comes after ${long(day(1))}.`,
      '',
    ].join('\n')
  )
})

test('B-R6: a detail taken out of the old letter by hand does not come back in the new request', async () => {
  // The address is chosen, then taken out of the letter's text before it is recorded as sent.
  const url = await prepareRequest(page, CONTACTOUT, { disclose: [ADDRESS, PHONE] })
  const ref = (await page.getByTestId('request-ref').innerText()).trim()
  const letter = page.getByRole('textbox', { name: 'Letter' })
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  const body = await letter.inputValue()
  expect(body).toContain(`Address: ${ADDRESS}\n`)
  await letter.fill(body.replace(`Address: ${ADDRESS}\n`, ''))
  await expect(async () => {
    await page.getByLabel('Date sent').fill(iso(day(-200)), { timeout: 2000 })
    await page.getByRole('button', { name: 'I’ve sent it' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()
  made.byHand = { url, id: url.split('/').pop() ?? '', ref }
  await page.goto(url)
  await recordReply(page, 'They say it is done', { daysAgo: 190 })
  await expect(page.getByTestId('disclosed-details')).not.toContainText('Banksia')
  await expect(page.getByTestId('disclosed-details')).toContainText(PHONE)

  // From the request's own page this time.
  const offer = page.getByTestId('recheck-offer')
  await expect(offer).toContainText(`Check ${CONTACTOUT} again`)
  await page.screenshot({ path: m3cEvidence('B-R6i-reminder-on-the-request-page.png'), fullPage: true })
  await offer.getByRole('button', { name: /^Prepare a new request/ }).click()
  // Another request's page: the new draft's.
  await expect(page).not.toHaveURL(url)
  await expect(page).toHaveURL(REQUEST_URL)
  await expect(page.getByTestId('request-status')).toHaveText('Draft')

  const freshRef = (await page.getByTestId('request-ref').innerText()).trim()
  const fresh = page.getByRole('textbox', { name: 'Letter' })
  await expect(fresh).toHaveValue(new RegExp(freshRef))
  await expect(fresh).not.toHaveValue(/Banksia/)
  await expect(fresh).toHaveValue(/\+61 491 570 156/)
  await expect(page.getByTestId('disclosed-details')).not.toContainText('Banksia')
  await expect(page.getByTestId('disclosed-details')).toContainText(PHONE)
  await page.screenshot({ path: m3cEvidence('B-R6j-new-request-without-the-removed-address.png'), fullPage: true })

  writeFileSync(
    m3cEvidence('B-R6-removed-detail-stays-out.log'),
    [
      `${ref} to ${CONTACTOUT}: prepared with the address and the phone number chosen; the line "Address: ${ADDRESS}" was taken out of the letter by hand before it was recorded as sent (${long(day(-200))}). Its record lists the phone number and no address. Recorded as done ${long(day(-190))}.`,
      `"Prepare a new request" on its own page → ${freshRef}: the letter and the list of details hold the phone number and no address.`,
      '',
    ].join('\n')
  )
})

test('B-R6: the browser asked for nothing outside the app', async () => {
  expect(outside).toEqual([])
})
