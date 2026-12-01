/**
 * M3 runtime checklist, Part A: A-R1 to A-R9, through the real pages.
 *
 * The life of a request after it is sent: replies and the timeline, what
 * it disclosed as sent, overdue, the complaint to the organisation, the
 * complaint for the regulator, the dashboard, and the one-off actions.
 *
 * One server with the registry as shipped. A request is made overdue by
 * recording it as sent on a date in the past, which the forms allow; the
 * clock is never faked.
 *
 * Only the fake persona is typed in. Nothing here contacts a broker, the
 * regulator or any other site: links to them are read (`href`), never
 * followed, and the last test fails if the browser asked for anything
 * outside the app.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import {
  BASE_URL,
  M3_EVIDENCE_DIR,
  PASSPHRASE,
  PERSONA,
  m3Evidence,
  m3FixEvidence,
  startApp,
  type AppServer,
} from './support/app'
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
  type SentRequest,
} from './support/flows'

test.describe.configure({ mode: 'serial' })

const EQUIFAX = 'Equifax Australia Marketing Services'
const EQUIFAX_LEGAL = 'Equifax Australia Marketing Services Pty Limited'
const EQUIFAX_EMAIL = 'customercomplaintsAU@equifax.com'
const QUANTIUM = 'Quantium'
const COTALITY = 'Cotality Australia (formerly CoreLogic)'
const COTALITY_EMAIL = 'AU-Privacy@Cotality.com'
const CONTACTOUT = 'ContactOut'
const THRYV = 'White Pages Australia (Thryv)'
const LUSHA = 'Lusha'
const LUSHA_LEGAL = 'Lusha Systems Inc'
const LUSHA_EMAIL = 'privacy@lusha.com'
const ROCKETREACH = 'RocketReach'
const EXPERIAN = 'Experian Australia'
const ZOOMINFO = 'ZoomInfo'
const APOLLO = 'Apollo.io'
const DOMAIN = 'Domain and Allhomes (CoStar Group)'

const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const ADDRESS_LINE = '12 Banksia Street, Paddington QLD 4064, Australia'
const NEW_STREET = '99 Wattle Road'

const OAIC_FORM = 'https://webform.oaic.gov.au/prod?entitytype=Complaint&layoutcode=ComplaintWF'
const OAIC_LODGE_PAGE = 'https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us'
/** Above a complaint to the organisation: which published template its wording is based on. A link read, never opened. */
const COMPLAINT_SOURCE = 'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency'
const COMPLAINT_NOTICE =
  'This wording is based on the privacy complaint template the OAIC publishes (read on 1 December 2026). It is not legal advice.'
const DNC_LINK = 'https://www.donotcall.gov.au/consumers/register-your-numbers'
const DNC_SOURCE = 'https://www.donotcall.gov.au/about/about-the-do-not-call-register'

const ACK_NOTE = 'An automatic reply: the wombat team has my request.'
const REFUSAL_REASON = 'You say you hold nothing about me, yet your marketing letters still arrive at my door.'
const OUTCOME = 'I want Lusha to stop, to tell me its source, and to say sorry in writing.'

let app: AppServer
let context: BrowserContext
let page: Page
let scratch: string
/** Every address the browser asked for outside the app. Must stay empty. */
const outside: string[] = []

/** The requests of this run, by what becomes of them. */
const made: Record<
  'answered' | 'done' | 'refused' | 'closed' | 'draft' | 'overdue' | 'notOverdue' | 'longOverdue' | 'regulator',
  SentRequest
> = {} as never

function dbFile(): string {
  return join(app.dataDir, 'remove-me.db')
}

function query<T>(sql: string): T[] {
  const db = new DatabaseSync(dbFile(), { readOnly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

/** True when `needle` is in `haystack` as UTF-8 or UTF-16 (either byte order). */
function holdsText(haystack: Buffer, needle: string): boolean {
  const utf16le = Buffer.from(needle, 'utf16le')
  const utf16be = Buffer.from(utf16le).swap16()
  return haystack.includes(Buffer.from(needle, 'utf8')) || haystack.includes(utf16le) || haystack.includes(utf16be)
}

/** Every file in the data directory, as bytes. */
function dataFiles(): Buffer[] {
  return readdirSync(app.dataDir).map((name) => readFileSync(join(app.dataDir, name)))
}

const state = () => page.getByTestId('request-status')
const timelineLabels = () => page.getByTestId('timeline-label')
const replyForm = (): Locator =>
  page.locator('form').filter({ has: page.getByText('Record what happened', { exact: true }) })
const attentionRows = () => page.getByTestId('attention-row')
const attentionRow = (ref: string) => page.locator(`[data-testid="attention-row"][data-ref="${ref}"]`)
const tableRow = (ref: string) => page.locator(`[data-testid="request-row"][data-ref="${ref}"]`)
const section = (id: string) => page.locator(`[data-testid="regulator-section"][data-section="${id}"]`)

async function openRequest(request: SentRequest): Promise<void> {
  await page.goto(request.url)
  await expect(page.getByTestId('request-ref')).toHaveText(request.ref)
}

/**
 * Sends the reply form of the page that is open, but for another request:
 * the form's hidden ID is changed before it is pressed. What a stale or
 * tampered page would send; the server must decide by the request's own
 * state, not by what the page showed.
 */
async function submitReplyFor(id: string, what: RegExp, daysAgo = 0): Promise<void> {
  const form = replyForm()
  await expect(form.getByRole('button', { name: 'Record it' })).toBeEnabled()
  await form.getByRole('radio', { name: what }).check()
  await form.getByLabel('Date it happened').fill(iso(day(-daysAgo)))
  await form.locator('input[name="id"]').evaluate((input, value) => {
    ;(input as HTMLInputElement).value = value
  }, id)
  await form.getByRole('button', { name: 'Record it' }).click()
}

/** The top of every letter, down to the list of details, for the email channel. */
function opening(recipient: string, details: string[]): string[] {
  return [
    long(day(0)),
    '',
    'Privacy Officer',
    recipient,
    '',
    'Dear Privacy Officer,',
    '',
    'I am writing about personal information you may hold about me. These details should let you find my records:',
    '',
    ...details,
    '',
  ]
}

/**
 * The complaint as the M3 brief words it (A3), with its placeholders filled
 * in by hand. Its own copy, so the app's template is compared with the
 * brief and not with itself.
 */
function complaintLetter(input: {
  ref: string
  organisation: string
  details: string[]
  sentDaysAgo: number
  principle: string
  asked: string
  paragraph: string
}): { subject: string; body: string } {
  const sent = long(day(-input.sentDaysAgo))
  return {
    subject: `Privacy complaint about my request of ${sent} (ref ${input.ref})`,
    body: [
      ...opening(input.organisation, input.details),
      `I am writing to make a privacy complaint about how ${input.organisation} has handled my personal information.`,
      '',
      `On ${sent} I sent you a request under Australian Privacy Principle ${input.principle} in Schedule 1 to the Privacy Act 1988 (Cth), reference ${input.ref}, asking you to ${input.asked}.`,
      '',
      input.paragraph,
      '',
      `To resolve this complaint, I would like you to act on my request and confirm in writing to ${PERSONA.email} that you have done so.`,
      '',
      'If I do not receive a response within 30 days of the date of this letter, or the complaint is not resolved, I may make a privacy complaint to the Office of the Australian Information Commissioner.',
      '',
      `Please quote reference ${input.ref} in your reply.`,
      '',
      'Yours faithfully,',
      FULL_NAME,
    ].join('\n'),
  }
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'tracking', evidenceDir: M3_EVIDENCE_DIR })
  context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
  scratch = mkdtempSync(join(tmpdir(), 'remove-me-e2e-tracking-'))
  await setUpVault(page)
  await completeOnboarding(page, 'full')
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
})

test('A-R1: an acknowledgement with a date and a note changes the state, joins the timeline in order, and its note is not in the database file', async () => {
  made.answered = await sendRequest(page, EQUIFAX, {}, 10)
  await openRequest(made.answered)
  await expect(state()).toHaveText('Sent')
  await expect(timelineLabels()).toHaveText(['You prepared this request', 'You sent the letter'])

  await recordReply(page, 'They acknowledged it', { daysAgo: 8, note: ACK_NOTE })

  await expect(state()).toHaveText('Acknowledged')
  await expect(timelineLabels()).toHaveText(['You prepared this request', 'You sent the letter', 'They acknowledged it'])
  const events = page.getByTestId('timeline-event')
  await expect(events.nth(1)).toContainText(long(day(-10)))
  await expect(events.nth(2)).toContainText(long(day(-8)))
  await expect(events.nth(2).getByTestId('timeline-note')).toHaveText(ACK_NOTE)
  // The form starts empty again for the next thing that happens.
  await expect(replyForm().getByLabel('Note (optional)')).toHaveValue('')
  await page.screenshot({ path: m3Evidence('A-R1-acknowledged-timeline.png'), fullPage: true })

  // The state and the kind and day of each event are readable; the note is sealed.
  expect(query(`SELECT status FROM requests WHERE id = '${made.answered.id}'`)).toEqual([{ status: 'acknowledged' }])
  const stored = query<{ type: string; occurred_at: string; sealed: string | null }>(
    `SELECT type, occurred_at, sealed FROM request_events WHERE request_id = '${made.answered.id}' ORDER BY created_at, rowid`
  )
  expect(stored.map((event) => event.type)).toEqual(['created', 'sent', 'acknowledged'])
  expect(stored[2].occurred_at).toBe(iso(day(-8)))
  expect(stored[2].sealed).toMatch(/^s1\./)
  for (const bytes of dataFiles()) {
    for (const secret of [ACK_NOTE, 'wombat', 'automatic reply']) expect(holdsText(bytes, secret), secret).toBe(false)
  }

  // It survives a reload: it came from the database, not from the page.
  await page.reload()
  await expect(page.getByTestId('timeline-note')).toHaveText(ACK_NOTE)
  writeFileSync(
    m3Evidence('A-R1-acknowledgement.log'),
    [
      `Request ${made.answered.ref} to ${EQUIFAX}, recorded as sent ${long(day(-10))}.`,
      `Recorded "They acknowledged it" dated ${long(day(-8))} with the note "${ACK_NOTE}".`,
      'State shown: Acknowledged. Timeline, in order: You prepared this request; You sent the letter; They acknowledged it (with the note).',
      `request_events rows: ${JSON.stringify(stored.map((event) => [event.type, event.occurred_at, event.sealed ? 'sealed' : null]))}`,
      `Files in the data directory scanned for the note's words (UTF-8 and UTF-16): ${JSON.stringify(readdirSync(app.dataDir))}: not found.`,
      '',
    ].join('\n')
  )
})

test('A-R2: asked for something and back, done, refused and closed; a reply on a draft, on a closed request, or dated before the request was sent is refused by the server', async () => {
  // "They asked me for something", and back.
  await openRequest(made.answered)
  await recordReply(page, 'They asked me for something', { daysAgo: 6, note: 'They want proof of who I am.' })
  await expect(state()).toHaveText('Action required')
  await expect(replyForm().getByRole('radio')).toHaveCount(4)
  await expect(replyForm().getByRole('radio', { name: /^They acknowledged it/ })).toHaveCount(0)
  await recordReply(page, 'I’ve dealt with that', { daysAgo: 5 })
  await expect(state()).toHaveText('Acknowledged')
  await expect(timelineLabels()).toHaveText([
    'You prepared this request',
    'You sent the letter',
    'They acknowledged it',
    'They asked you for something',
    'You dealt with what they asked for',
  ])
  await page.screenshot({ path: m3Evidence('A-R2a-asked-and-dealt-with.png'), fullPage: true })

  // Done: nothing more can be recorded.
  made.done = await sendRequest(page, QUANTIUM, {}, 5)
  await openRequest(made.done)
  await recordReply(page, 'They say it is done', { daysAgo: 1 })
  await expect(state()).toHaveText('Completed')
  await expect(replyForm()).toHaveCount(0)
  await page.screenshot({ path: m3Evidence('A-R2b-completed.png'), fullPage: true })

  // Refused: it can then only be closed (or complained about, A-R5).
  made.refused = await sendRequest(page, COTALITY, {}, 6)
  await openRequest(made.refused)
  await recordReply(page, 'They refused', { daysAgo: 3, note: 'They say they hold nothing about me.' })
  await expect(state()).toHaveText('Refused')
  await expect(replyForm().getByRole('radio')).toHaveCount(1)
  await expect(replyForm().getByRole('radio', { name: /^Close this request/ })).toBeVisible()
  await page.screenshot({ path: m3Evidence('A-R2c-refused.png'), fullPage: true })

  // Closed: nothing more can be recorded.
  made.closed = await sendRequest(page, CONTACTOUT, {}, 5)
  await openRequest(made.closed)
  await recordReply(page, 'Close this request')
  await expect(state()).toHaveText('Closed')
  await expect(replyForm()).toHaveCount(0)
  await expect(timelineLabels()).toHaveText(['You prepared this request', 'You sent the letter', 'You closed this request'])
  await page.screenshot({ path: m3Evidence('A-R2d-closed.png'), fullPage: true })

  // A draft: its page offers no way to record a reply.
  const draftUrl = await prepareRequest(page, QUANTIUM, { kind: /^Give access/ })
  made.draft = { url: draftUrl, id: draftUrl.split('/').pop() ?? '', ref: (await page.getByTestId('request-ref').innerText()).trim() }
  await expect(state()).toHaveText('Draft')
  await expect(replyForm()).toHaveCount(0)
  await expect(page.getByTestId('timeline')).toHaveCount(0)

  // The server refuses each of the three, whatever a page sends it.
  // 1. A date before the request was sent (it was sent ten days ago).
  await openRequest(made.answered)
  await submitReplyFor(made.answered.id, /^They asked me for something/, 11)
  await expect(replyForm().getByRole('alert')).toHaveText('The date cannot be before the request was sent.')
  await page.screenshot({ path: m3Evidence('A-R2e-date-before-sent-refused.png'), fullPage: true })

  // 2. A reply for the draft, sent from this request's form.
  await submitReplyFor(made.draft.id, /^They asked me for something/)
  await expect(replyForm().getByRole('alert')).toHaveText('A reply can only be recorded on a request that has been sent.')
  await page.screenshot({ path: m3Evidence('A-R2f-reply-on-draft-refused.png'), fullPage: true })

  // 3. A reply for the closed request, sent the same way.
  await page.reload()
  await submitReplyFor(made.closed.id, /^They refused/)
  await expect(replyForm().getByRole('alert')).toContainText('That cannot be recorded on this request as it stands.')
  await page.screenshot({ path: m3Evidence('A-R2g-reply-on-closed-refused.png'), fullPage: true })

  // None of the three changed anything.
  const states = query<{ id: string; status: string; events: number }>(
    `SELECT r.id, r.status, (SELECT COUNT(*) FROM request_events e WHERE e.request_id = r.id) AS events FROM requests r`
  )
  const stored = (request: SentRequest) => states.find((row) => row.id === request.id)
  expect(stored(made.answered)).toMatchObject({ status: 'acknowledged', events: 5 })
  expect(stored(made.draft)).toMatchObject({ status: 'draft', events: 1 })
  expect(stored(made.closed)).toMatchObject({ status: 'closed', events: 3 })
  expect(stored(made.done)).toMatchObject({ status: 'completed', events: 3 })
  expect(stored(made.refused)).toMatchObject({ status: 'refused', events: 3 })

  writeFileSync(
    m3Evidence('A-R2-replies-and-refusals.log'),
    [
      `${made.answered.ref}: sent → acknowledged → action required ("They asked me for something") → acknowledged ("I’ve dealt with that").`,
      `${made.done.ref}: sent → completed ("They say it is done"); no form to record anything more.`,
      `${made.refused.ref}: sent → refused ("They refused"); only "Close this request" is offered.`,
      `${made.closed.ref}: sent → closed ("Close this request"); no form to record anything more.`,
      `${made.draft.ref}: a draft; its page has no timeline and no form.`,
      'Server refusals, each sent through the reply form of an open page:',
      `  dated ${long(day(-11))}, before the request was sent (${long(day(-10))}) → "The date cannot be before the request was sent."`,
      `  for the draft ${made.draft.ref} (form's ID changed) → "A reply can only be recorded on a request that has been sent."`,
      `  for the closed ${made.closed.ref} (form's ID changed) → "That cannot be recorded on this request as it stands. ..."`,
      `After them, states and event counts in the database: ${JSON.stringify(states.map((row) => [row.status, row.events]))}`,
      '',
    ].join('\n')
  )
})

test('A-R3: a request sent 31 days ago is overdue on the dashboard under "Needs your attention"; one sent 29 days ago is not', async () => {
  made.overdue = await sendRequest(page, EQUIFAX, { kind: /^Give access/, disclose: [ADDRESS_LINE] }, 31)
  made.notOverdue = await sendRequest(page, THRYV, { kind: /^Give access/ }, 29)
  made.longOverdue = await sendRequest(page, ROCKETREACH, {}, 45)

  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Needs your attention' })).toBeVisible()

  const overdue = attentionRow(made.overdue.ref)
  await expect(overdue).toHaveAttribute('data-reason', 'complain')
  await expect(overdue).toContainText(EQUIFAX)
  await expect(overdue.getByTestId('attention-why')).toHaveText(`Overdue: a reply was due ${long(day(-1))}`)
  await expect(overdue.getByRole('link', { name: /^Prepare a complaint/ })).toHaveAttribute('href', `/requests/${made.overdue.id}`)
  await expect(attentionRow(made.notOverdue.ref)).toHaveCount(0)

  // The table agrees: due yesterday and overdue; due tomorrow and not.
  await expect(tableRow(made.overdue.ref).getByTestId('request-due')).toContainText(long(day(-1)))
  await expect(tableRow(made.overdue.ref).getByText('Overdue')).toBeVisible()
  await expect(tableRow(made.notOverdue.ref).getByTestId('request-due')).toHaveText(long(day(1)))
  await expect(tableRow(made.notOverdue.ref).getByText('Overdue')).toHaveCount(0)
  await page.screenshot({ path: m3Evidence('A-R3-overdue-needs-attention.png'), fullPage: true })

  // Overdue is worked out, never stored.
  const stored = query<Record<string, unknown>>(`SELECT * FROM requests WHERE id = '${made.overdue.id}'`)
  expect(stored[0]).toMatchObject({ status: 'sent', sent_at: iso(day(-31)), due_at: iso(day(-1)) })
  expect(JSON.stringify(stored)).not.toMatch(/overdue/i)

  // On its own page too.
  await openRequest(made.overdue)
  await expect(page.getByRole('main').getByText('Overdue', { exact: true })).toBeVisible()
  await openRequest(made.notOverdue)
  await expect(page.getByRole('main').getByText('Overdue', { exact: true })).toHaveCount(0)

  writeFileSync(
    m3Evidence('A-R3-overdue.log'),
    [
      `${made.overdue.ref} (${EQUIFAX}, access): sent ${long(day(-31))}, due ${long(day(-1))} → under "Needs your attention" as "Overdue", with "Prepare a complaint".`,
      `${made.notOverdue.ref} (${THRYV}, access): sent ${long(day(-29))}, due ${long(day(1))} → not in the list, no "Overdue" badge.`,
      `Stored for the overdue one: status "sent", sent_at ${iso(day(-31))}, due_at ${iso(day(-1))}; no column or value says "overdue".`,
      '',
    ].join('\n')
  )
})

test('A-R7: after a request is sent, changing the profile\'s address does not change what the sent request says it disclosed', async () => {
  const disclosedThen = `Name:${FULL_NAME}Email:${PERSONA.email}Address:${ADDRESS_LINE}`
  await openRequest(made.overdue)
  await expect(page.getByTestId('disclosed-details')).toHaveText(disclosedThen)
  await expect(page.getByTestId('disclosed-basis')).toContainText(
    `These are the details the letter carried, kept from when it was written; you recorded it as sent on ${long(day(-31))}.`
  )
  await page.screenshot({ path: m3Evidence('A-R7a-disclosed-before-profile-change.png'), fullPage: true })

  // Change the address on the profile. The row keeps its ID, so a live lookup would follow it.
  await page.goto('/profile')
  const addresses = page.getByRole('region', { name: 'Addresses', exact: true })
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  const first = addresses.getByRole('group', { name: 'Address 1' })
  await expect(first.getByLabel('Street address')).toHaveValue(PERSONA.address.line1)
  await first.getByLabel('Street address').fill(NEW_STREET)
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  await expect(addresses.getByRole('listitem').first()).toContainText(NEW_STREET)
  await page.screenshot({ path: m3Evidence('A-R7b-profile-address-changed.png'), fullPage: true })

  // The sent request still says what it disclosed then.
  await openRequest(made.overdue)
  await expect(page.getByTestId('disclosed-details')).toHaveText(disclosedThen)
  await expect(page.getByTestId('sent-letter-body')).toContainText(`Address: ${ADDRESS_LINE}`)
  await expect(page.getByRole('main')).not.toContainText('Wattle')
  await page.screenshot({ path: m3Evidence('A-R7c-sent-request-unchanged.png'), fullPage: true })

  // A draft, by contrast, shows the profile as it is now.
  await page.goto(`/brokers`)
  await page.getByRole('link', { name: `Prepare request for ${LUSHA}` }).click()
  await expect(page.getByRole('checkbox', { name: /99 Wattle Road/ })).toBeVisible()

  writeFileSync(
    m3Evidence('A-R7-disclosed-as-sent.log'),
    [
      `${made.overdue.ref}, sent ${long(day(-31))} with the address ticked, showed: ${disclosedThen}`,
      `The profile's address was then changed to "${NEW_STREET}, ..." on /profile (the row keeps its ID).`,
      `The sent request still shows: ${disclosedThen}, and "These are the details the letter carried, kept from when it was written".`,
      'The prepare form for a new request offers the new address.',
      '',
    ].join('\n')
  )
})

test('A-R4: the complaint for the overdue request has the exact wording, the reference, the sent date and the right principle, goes to the same recipient, and "I\'ve sent the complaint" sets a due date 30 days on; it is not offered otherwise', async () => {
  // Not offered for a request that is not overdue or refused, a completed one or a draft; and there is no page for it.
  for (const request of [made.notOverdue, made.done, made.answered]) {
    await openRequest(request)
    await expect(page.getByRole('button', { name: /^Prepare a complaint to/ })).toHaveCount(0)
    const response = await page.goto(`${request.url}/complaint`)
    expect(response?.status(), request.ref).toBe(404)
  }
  await page.goto(made.draft.url)
  await expect(page.getByRole('button', { name: /^Prepare a complaint to/ })).toHaveCount(0)
  await page.screenshot({ path: m3Evidence('A-R4a-not-offered-when-not-overdue.png'), fullPage: true })

  // Offered for the overdue one. Nobody has responded, so no reason is asked for.
  await openRequest(made.overdue)
  await expect(page.getByTestId('recipient-email')).toHaveText(EQUIFAX_EMAIL)
  await expect(page.getByLabel('Why their response does not resolve your request')).toHaveCount(0)
  await page.screenshot({ path: m3Evidence('A-R4b-complaint-offered.png'), fullPage: true })
  await prepareComplaint(page, EQUIFAX)

  const expected = complaintLetter({
    ref: made.overdue.ref,
    organisation: EQUIFAX_LEGAL,
    // What the request disclosed when it was sent: the address as it was then.
    details: [`Name: ${FULL_NAME}`, `Email: ${PERSONA.email}`, `Address: ${ADDRESS_LINE}`],
    sentDaysAgo: 31,
    principle: '12.1',
    asked: 'give me access to the personal information you hold about me',
    // Sent 31 days ago: 31 days have passed, so the letter says "more than 30".
    paragraph:
      'I have not received a response. More than 30 days have passed since then, and I consider that a reasonable period to respond has ended.',
  })
  await expect(page.getByLabel('Subject')).toHaveValue(expected.subject)
  await expect(page.getByLabel('Complaint', { exact: true })).toHaveValue(expected.body)
  await expect(page.getByTestId('request-ref')).toHaveText(made.overdue.ref)
  // The same recipient, by the same channel, as the request.
  await expect(page.getByTestId('recipient-email')).toHaveText(EQUIFAX_EMAIL)
  await expect(page.getByTestId('complaint-channel')).toHaveText('Email')
  // It discloses what the request disclosed, and nothing of the profile as it is now.
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Address:${ADDRESS_LINE}`
  )
  const shown = `${await page.getByRole('main').innerText()}\n${expected.body}`
  for (const undisclosed of ['Wattle', PERSONA.oldEmail, 'Ashgrove', '491 570 156']) {
    expect(shown, undisclosed).not.toContain(undisclosed)
  }
  expect(shown).not.toMatch(/delet|eras/i)
  // A complaint has no legislative wording to check: the page says which published template it is based on instead.
  const wordingNotice = page.getByTestId('complaint-wording-notice')
  await expect(wordingNotice).toContainText(COMPLAINT_NOTICE)
  await expect(wordingNotice.getByRole('link')).toHaveAttribute('href', COMPLAINT_SOURCE)
  await expect(wordingNotice.getByRole('link')).toHaveAttribute('rel', 'noreferrer noopener')
  await expect(page.getByTestId('draft-wording-notice')).toHaveCount(0)
  await expect(page.getByTestId('wording-notice')).toHaveCount(0)
  await expect(page.getByRole('main')).not.toContainText('checked against the legislation')
  await page.screenshot({ path: m3Evidence('A-R4c-complaint-exact-wording.png'), fullPage: true })
  // Fix round, I3: "is based on", not "follows".
  await expect(wordingNotice).not.toContainText('follows')
  await wordingNotice.screenshot({ path: m3FixEvidence('I3a-complaint-notice-based-on.png') })
  writeFileSync(m3Evidence('A-R4-complaint-as-shown.txt'), `Subject: ${expected.subject}\n\n${expected.body}\n`)

  // The same tools as a letter. Edit: the notice changes; save; put it back.
  const body = page.getByLabel('Complaint', { exact: true })
  await body.fill(`${expected.body}\n\nP.S. Please answer by email.`)
  await expect(page.getByTestId('changed-wording-notice')).toContainText('You have changed the wording.')
  await expect(page.getByTestId('changed-wording-notice')).toContainText('as this app wrote it, not your changes')
  await expect(page.getByTestId('changed-wording-notice')).not.toContainText('follows')
  await page.getByTestId('changed-wording-notice').screenshot({ path: m3FixEvidence('I3b-complaint-notice-changed-wording.png') })
  await expect(page.getByTestId('changed-wording-notice')).toContainText('It is not legal advice.')
  await expect(page.getByTestId('complaint-wording-notice')).toHaveCount(0)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()
  await page.reload()
  await expect(body).toHaveValue(`${expected.body}\n\nP.S. Please answer by email.`)
  await expect(page.getByTestId('changed-wording-notice')).toBeVisible()
  await page.screenshot({ path: m3Evidence('A-R4d-complaint-edited-changed-notice.png'), fullPage: true })
  await expect(page.getByRole('button', { name: 'Discard this complaint' })).toBeEnabled()
  await body.fill(expected.body)
  await expect(page.getByTestId('changed-wording-notice')).toHaveCount(0)
  await expect(page.getByTestId('complaint-wording-notice')).toContainText(COMPLAINT_NOTICE)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()

  // Copy.
  await page.getByRole('button', { name: 'Copy letter' }).click()
  await expect(page.getByText('Copied to the clipboard.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Subject: ${expected.subject}\n\n${expected.body}`)

  // "Open in mail app": read, never followed. The complaint is too long for the link, so it would be copied.
  const mailto = page.getByTestId('mailto-link')
  await expect(mailto).toHaveAttribute('href', `mailto:${EQUIFAX_EMAIL}?subject=${encodeURIComponent(expected.subject)}`)
  await expect(page.getByTestId('mailto-copies')).toBeVisible()

  // .eml, built in the browser.
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download .eml' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe(`complaint-${made.overdue.ref}.eml`)
  const saved = join(scratch, file.suggestedFilename())
  await file.saveAs(saved)
  const eml = readFileSync(saved, 'utf8')
  expect(eml).toContain(`To: ${EQUIFAX_EMAIL}\r\n`)
  expect(eml).toContain('X-Unsent: 1\r\n')
  expect(eml.replace(/\r\n /g, ' ')).toContain(`Subject: ${expected.subject}\r\n`)
  writeFileSync(m3Evidence('A-R4-complaint.eml'), eml)

  // "I've sent the complaint", today: due 30 days on, an event, and the state does not change.
  await sendComplaint(page, 0)
  await expect(page).toHaveURL(made.overdue.url)
  await expect(page.getByTestId('complaint-status')).toContainText(
    `Complaint sent ${long(day(0))}, reply due ${long(day(30))}`
  )
  await expect(state()).toHaveText('Sent')
  await expect(timelineLabels()).toHaveText(['You prepared this request', 'You sent the letter', 'You sent them your complaint'])
  await expect(page.getByTestId('timeline-event').last()).toContainText(long(day(0)))
  // The request's own "Overdue" gives way to the complaint's due date, and no second complaint is offered.
  await expect(page.getByRole('main').getByText('Overdue', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Prepare a complaint to/ })).toHaveCount(0)
  await page.screenshot({ path: m3Evidence('A-R4e-complaint-sent-due-in-30-days.png'), fullPage: true })

  expect(
    query(`SELECT status, sent_at, due_at, complaint_sent_at, complaint_due_at FROM requests WHERE id = '${made.overdue.id}'`)
  ).toEqual([
    {
      status: 'sent',
      sent_at: iso(day(-31)),
      due_at: iso(day(-1)),
      complaint_sent_at: iso(day(0)),
      complaint_due_at: iso(day(30)),
    },
  ])
  // The complaint itself is sealed: none of its words are in the file.
  for (const bytes of dataFiles()) {
    for (const secret of ['privacy complaint', 'Privacy complaint about my request', PERSONA.lastName, 'Banksia']) {
      expect(holdsText(bytes, secret), secret).toBe(false)
    }
  }

  // In lists too.
  await page.goto('/requests')
  await expect(tableRow(made.overdue.ref).getByTestId('request-complaint')).toHaveText(
    `Complaint sent ${long(day(0))}, reply due ${long(day(30))}`
  )
  await expect(tableRow(made.overdue.ref).getByText('Overdue')).toHaveCount(0)
  await page.screenshot({ path: m3Evidence('A-R4f-complaint-in-requests-list.png'), fullPage: true })

  // The sent complaint can be read, and no longer changed.
  await page.goto(`${made.overdue.url}/complaint`)
  await expect(page.getByTestId('sent-letter-body')).toHaveText(expected.body)
  await expect(page.getByLabel('Complaint', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'I’ve sent the complaint' })).toHaveCount(0)

  writeFileSync(
    m3Evidence('A-R4-complaint.log'),
    [
      `Not offered, and /complaint answers 404, for ${made.notOverdue.ref} (sent 29 days ago), ${made.done.ref} (completed) and ${made.answered.ref} (acknowledged, not overdue); not offered on the draft.`,
      `Offered for ${made.overdue.ref} (sent ${long(day(-31))}, overdue). Subject and body equal the brief's wording, with principle 12.1 for an access request.`,
      `Recipient: ${EQUIFAX_EMAIL}, by email, as the request.`,
      'Tools: edit (the changed-wording notice appears and goes), Save, Copy letter (clipboard equals subject and body), the mailto link (recipient and subject; read, not followed), .eml (complaint-REF.eml, To and X-Unsent).',
      `"I've sent the complaint" today → "Complaint sent ${long(day(0))}, reply due ${long(day(30))}" on the request and in the list; state still "Sent"; timeline gains "You sent them your complaint".`,
      '',
    ].join('\n')
  )
})

test('A-R5: a refused request\'s complaint requires the person\'s reason and carries it', async () => {
  await openRequest(made.refused)
  const reason = page.getByLabel('Why their response does not resolve your request')
  await expect(reason).toBeVisible()

  // Without a reason the server refuses.
  const prepare = page.getByRole('button', { name: `Prepare a complaint to ${COTALITY}` })
  await expect(prepare).toBeEnabled()
  await prepare.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Say why their response does not resolve your request.' })).toBeVisible()
  await expect(page).toHaveURL(made.refused.url)
  expect((await page.goto(`${made.refused.url}/complaint`))?.status()).toBe(404)
  await openRequest(made.refused)
  await page.screenshot({ path: m3Evidence('A-R5a-reason-required.png'), fullPage: true })

  await prepareComplaint(page, COTALITY, REFUSAL_REASON)
  const expected = complaintLetter({
    ref: made.refused.ref,
    // The entry has no legal name, so the letter is addressed to its name.
    organisation: COTALITY,
    details: [`Name: ${FULL_NAME}`, `Email: ${PERSONA.email}`],
    sentDaysAgo: 6,
    principle: '7.6',
    asked: 'stop using or disclosing my personal information for direct marketing and tell me the source of that information',
    paragraph: `You responded on ${long(day(-3))}, but your response does not resolve my request: ${REFUSAL_REASON}`,
  })
  await expect(page.getByLabel('Subject')).toHaveValue(expected.subject)
  await expect(page.getByLabel('Complaint', { exact: true })).toHaveValue(expected.body)
  await expect(page.getByTestId('recipient-email')).toHaveText(COTALITY_EMAIL)
  await page.screenshot({ path: m3Evidence('A-R5b-complaint-with-reason.png'), fullPage: true })
  writeFileSync(m3Evidence('A-R5-complaint-as-shown.txt'), `Subject: ${expected.subject}\n\n${expected.body}\n`)

  // Sent: the request stays refused.
  await sendComplaint(page, 0)
  await expect(state()).toHaveText('Refused')
  await expect(page.getByTestId('complaint-status')).toContainText(
    `Complaint sent ${long(day(0))}, reply due ${long(day(30))}`
  )
  expect(query(`SELECT status, complaint_due_at FROM requests WHERE id = '${made.refused.id}'`)).toEqual([
    { status: 'refused', complaint_due_at: iso(day(30)) },
  ])
  for (const bytes of dataFiles()) expect(holdsText(bytes, 'marketing letters still arrive')).toBe(false)
  await page.screenshot({ path: m3Evidence('A-R5c-refused-stays-refused.png'), fullPage: true })

  writeFileSync(
    m3Evidence('A-R5-refused-complaint.log'),
    [
      `${made.refused.ref} (${COTALITY}) was refused on ${long(day(-3))}.`,
      'Preparing a complaint without a reason → "Say why their response does not resolve your request."; no complaint made (its page answers 404).',
      `With the reason, the complaint reads: "You responded on ${long(day(-3))}, but your response does not resolve my request: ${REFUSAL_REASON}"`,
      'After "I\'ve sent the complaint" the state is still "Refused", with the complaint due in 30 days. The reason is not readable in the database file.',
      '',
    ].join('\n')
  )
})

test('A-R8: the dashboard counts match the requests, and the attention list is in the stated order', async () => {
  // They ask for something again on the first request.
  await openRequest(made.answered)
  await recordReply(page, 'They asked me for something', { daysAgo: 1 })
  await expect(state()).toHaveText('Action required')

  // A request whose complaint went 31 days ago: its answer is one day late.
  made.regulator = await sendRequest(page, LUSHA, { disclose: [PERSONA.oldEmail] }, 70)
  await openRequest(made.regulator)
  await prepareComplaint(page, LUSHA)
  await sendComplaint(page, 31)
  await expect(page.getByTestId('complaint-status')).toContainText(
    `Complaint sent ${long(day(-31))}, reply due ${long(day(-1))}`
  )

  await page.goto('/dashboard')
  // Nine requests: one draft; three waiting (sent 29 days ago, and two with a complaint just sent);
  // three that need the person; two finished (completed, closed).
  await expect(page.getByTestId('count-drafts')).toHaveText('1')
  await expect(page.getByTestId('count-waiting')).toHaveText('3')
  await expect(page.getByTestId('count-needs-you')).toHaveText('3')
  await expect(page.getByTestId('count-finished')).toHaveText('2')
  await expect(page.getByTestId('request-row')).toHaveCount(9)

  // Most urgent first: asked for something; overdue; complaint overdue; drafts.
  await expect(attentionRows()).toHaveCount(4)
  const order = await attentionRows().evaluateAll((rows) =>
    rows.map((row) => [row.getAttribute('data-reason'), row.getAttribute('data-ref')])
  )
  expect(order).toEqual([
    ['asked', made.answered.ref],
    ['complain', made.longOverdue.ref],
    ['regulator', made.regulator.ref],
    ['draft', made.draft.ref],
  ])
  await expect(attentionRow(made.answered.ref).getByTestId('attention-why')).toHaveText('They asked you for something')
  await expect(attentionRow(made.longOverdue.ref).getByRole('link')).toHaveText('Prepare a complaint')
  await expect(attentionRow(made.regulator.ref).getByTestId('attention-why')).toHaveText(
    `Complaint overdue: a reply was due ${long(day(-1))}`
  )
  await expect(attentionRow(made.regulator.ref).getByRole('link')).toHaveText('Prepare your OAIC complaint')
  await expect(attentionRow(made.draft.ref).getByTestId('attention-why')).toHaveText('Draft, not yet sent')
  // Each row links to its request.
  for (const request of [made.answered, made.longOverdue, made.regulator, made.draft]) {
    await expect(attentionRow(request.ref).getByRole('link')).toHaveAttribute('href', `/requests/${request.id}`)
  }
  await page.screenshot({ path: m3Evidence('A-R8-dashboard-counts-and-attention.png'), fullPage: true })

  // The counts against the database: every request is counted once.
  const stored = query<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM requests GROUP BY status ORDER BY status')
  expect(stored).toEqual([
    { status: 'action_required', n: 1 },
    { status: 'closed', n: 1 },
    { status: 'completed', n: 1 },
    { status: 'draft', n: 1 },
    { status: 'refused', n: 1 },
    { status: 'sent', n: 4 },
  ])

  await attentionRow(made.regulator.ref).getByRole('link').click()
  await expect(page).toHaveURL(made.regulator.url)

  writeFileSync(
    m3Evidence('A-R8-dashboard.log'),
    [
      `Requests by stored state: ${JSON.stringify(stored)} (9 in all).`,
      'Dashboard counts: Drafts 1; Waiting for a reply 3; Needs you 3; Finished 2 (sum 9).',
      '  Waiting: sent 29 days ago; overdue with its complaint sent today; refused with its complaint sent today.',
      '  Needs you: asked for something; sent 45 days ago with no complaint; complaint sent 31 days ago.',
      `Attention list, in order: ${JSON.stringify(order)}`,
      '',
    ].join('\n')
  )
})

test('A-R6: with the complaint sent 31 days ago the OAIC page has every section filled from the timeline, Copy and the text file work, the form link has the right href, and "I\'ve lodged it" makes the request escalated; before that it is not offered and not found', async () => {
  // Before the complaint is overdue: not offered, and the address answers 404.
  for (const request of [made.overdue, made.refused, made.notOverdue]) {
    await openRequest(request)
    await expect(page.getByRole('link', { name: 'Prepare your OAIC complaint' })).toHaveCount(0)
    expect((await page.goto(`${request.url}/regulator`))?.status(), request.ref).toBe(404)
  }
  await openRequest(made.overdue)
  await page.screenshot({ path: m3Evidence('A-R6a-not-offered-before-complaint-overdue.png'), fullPage: true })

  // Offered once the complaint is a day late.
  await openRequest(made.regulator)
  const offer = page.getByRole('link', { name: 'Prepare your OAIC complaint' })
  await expect(offer).toHaveAttribute('href', `/requests/${made.regulator.id}/regulator`)
  await page.screenshot({ path: m3Evidence('A-R6b-regulator-offered.png'), fullPage: true })
  await offer.click()
  await expect(page).toHaveURL(`${made.regulator.url}/regulator`)
  await expect(page.getByRole('heading', { name: `Your OAIC complaint about ${LUSHA}` })).toBeVisible()
  await expect(page.getByRole('button', { name: 'I’ve lodged it with the OAIC' })).toBeEnabled()

  // What the page states.
  const notes = page.getByTestId('regulator-notes')
  await expect(notes).toContainText('This app lodges nothing.')
  await expect(notes).toContainText(
    'You must complain to the organisation first and give it at least 30 days. If it does not respond within 30 days, or you are not happy with its response, you can lodge a complaint with the OAIC.'
  )
  await expect(notes).toContainText('You can withdraw your complaint at any time.')
  await expect(notes).toContainText(
    'For some industries (energy and water, financial services, telecommunications, public transport in Victoria, tolling) an external dispute resolution scheme may have to be tried before the OAIC.'
  )
  const schemes = page.getByTestId('schemes-link')
  await expect(schemes).toHaveAttribute('href', OAIC_LODGE_PAGE)
  await expect(schemes).toHaveAttribute('rel', 'noreferrer noopener')

  // Every section the OAIC asks for, in its order, filled from the request and its timeline.
  await expect(page.getByTestId('regulator-section').locator('h2')).toHaveText([
    'Your name',
    'Your contact details',
    'The organisation you are complaining about',
    'What happened and when',
    'Your complaint to the organisation and its response',
    'Reference numbers',
    'Action the organisation has taken',
    'The outcome you want',
    'The organisation’s ABN',
  ])
  const text = (id: string) => section(id).getByTestId('section-text')
  const ref = made.regulator.ref
  const complaintSubject = `Privacy complaint about my request of ${long(day(-70))} (ref ${ref})`
  await expect(text('name')).toHaveText(FULL_NAME)
  // The contact email and nothing else: the old mailbox the request disclosed is not a way to reach the person.
  await expect(text('contact')).toHaveText(`Email: ${PERSONA.email}`)
  await expect(text('organisation')).toHaveText(`${LUSHA_LEGAL}\nWebsite: lusha.com`)
  const happened = [
    `On ${long(day(-70))} I sent ${LUSHA_LEGAL} a request under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth), asking it to stop using or disclosing my personal information for direct marketing and to tell me the source of that information. I sent it by email to ${LUSHA_EMAIL}. The reference on my request is ${ref}.`,
    `On ${long(day(-31))} I sent it a written privacy complaint about this, by email to ${LUSHA_EMAIL}.`,
    'I have not received a response to my complaint in the 30 days I gave it.',
  ].join('\n\n')
  await expect(text('happened')).toHaveText(happened)
  await expect(text('complaint')).toContainText(`My complaint to ${LUSHA_LEGAL}, sent on ${long(day(-31))} by email to ${LUSHA_EMAIL}:`)
  await expect(text('complaint')).toContainText(`Subject: ${complaintSubject}`)
  await expect(text('complaint')).toContainText('I am writing to make a privacy complaint about how Lusha Systems Inc has handled my personal information.')
  await expect(text('complaint')).toContainText('Its response:\n\nNone. I have not received a response to my complaint in the 30 days I gave it.')
  await expect(text('references')).toHaveText(`The reference on my request and my complaint: ${ref}`)
  await expect(text('action')).toHaveText('None that I know of.')
  const defaultOutcome = `I want ${LUSHA_LEGAL} to stop using or disclosing my personal information for direct marketing, to tell me the source of that information, and to confirm in writing that it has done so.`
  await expect(text('outcome')).toHaveValue(defaultOutcome)
  await expect(text('abn')).toHaveText('Add the organisation’s ABN here if you know it.')
  const main = await page.getByRole('main').innerText()
  expect(main).not.toMatch(/delet|eras/i)
  await page.screenshot({ path: m3Evidence('A-R6c-regulator-sections.png'), fullPage: true })

  // Copy one section.
  await section('happened').getByRole('button', { name: 'Copy What happened and when' }).click()
  await expect(section('happened').getByText('Copied.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(happened)

  // The outcome can be changed and is kept.
  await text('outcome').fill(OUTCOME)
  await section('outcome').getByRole('button', { name: 'Save the outcome' }).click()
  await expect(section('outcome').getByText('Saved.')).toBeVisible()
  await page.reload()
  await expect(text('outcome')).toHaveValue(OUTCOME)
  for (const bytes of dataFiles()) expect(holdsText(bytes, 'say sorry in writing')).toBe(false)

  // Copy everything.
  await page.getByRole('button', { name: 'Copy everything' }).click()
  await expect(page.getByTestId('sheet-message')).toHaveText('Everything copied to the clipboard.')
  const everything = await page.evaluate(() => navigator.clipboard.readText())
  expect(everything.startsWith(`YOUR NAME\n\n${FULL_NAME}\n\n\nYOUR CONTACT DETAILS\n\nEmail: ${PERSONA.email}\n\n\n`)).toBe(true)
  expect(everything).toContain(`WHAT HAPPENED AND WHEN\n\n${happened}\n\n\n`)
  expect(everything).toContain(`THE OUTCOME YOU WANT\n\n${OUTCOME}\n\n\n`)
  expect(everything).toContain(`REFERENCE NUMBERS\n\nThe reference on my request and my complaint: ${ref}`)

  // The text file, built in the browser: nothing is asked of the server for it.
  const requests: string[] = []
  const watch = (request: import('@playwright/test').Request) => requests.push(`${request.method()} ${request.url()}`)
  page.on('request', watch)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download as a text file' }).click()
  const file = await download
  page.off('request', watch)
  expect(file.suggestedFilename()).toBe(`oaic-complaint-${ref}.txt`)
  const saved = join(scratch, file.suggestedFilename())
  await file.saveAs(saved)
  expect(readFileSync(saved, 'utf8')).toBe(everything)
  expect(requests.filter((entry) => !entry.includes('blob:'))).toEqual([])
  writeFileSync(m3Evidence('A-R6-oaic-complaint.txt'), everything)

  // The link to the OAIC's own form: read, never followed.
  const formLink = page.getByTestId('regulator-form-link')
  await expect(formLink).toHaveAttribute('href', OAIC_FORM)
  await expect(formLink).toHaveAttribute('target', '_blank')
  await expect(formLink).toHaveAttribute('rel', 'noreferrer noopener')
  await page.screenshot({ path: m3Evidence('A-R6d-regulator-outcome-and-form-link.png'), fullPage: true })

  // A lodging date before the complaint was sent is refused.
  await page.getByLabel('Date lodged').fill(iso(day(-40)))
  await page.getByRole('button', { name: 'I’ve lodged it with the OAIC' }).click()
  await expect(
    page.getByRole('alert').filter({ hasText: 'The date cannot be before you sent your complaint to the organisation.' })
  ).toBeVisible()

  // "I've lodged it", today: escalated, with an event.
  await page.getByLabel('Date lodged').fill(iso(day(0)))
  await page.getByRole('button', { name: 'I’ve lodged it with the OAIC' }).click()
  await expect(page).toHaveURL(made.regulator.url)
  await expect(state()).toHaveText('Escalated')
  await expect(timelineLabels().last()).toHaveText('You lodged a complaint with the OAIC')
  await expect(page.getByTestId('regulator-status')).toContainText(`You lodged a complaint with the OAIC on ${long(day(0))}`)
  // From here it can only be completed or closed.
  await expect(replyForm().getByRole('radio')).toHaveCount(2)
  await page.screenshot({ path: m3Evidence('A-R6e-escalated.png'), fullPage: true })
  expect(query(`SELECT status FROM requests WHERE id = '${made.regulator.id}'`)).toEqual([{ status: 'escalated' }])
  expect(
    query<{ type: string }>(
      `SELECT type FROM request_events WHERE request_id = '${made.regulator.id}' ORDER BY created_at, rowid`
    ).map((event) => event.type)
  ).toEqual(['created', 'sent', 'complaint_sent', 'escalated'])

  // What was prepared stays readable as a record, with nothing left to press.
  await page.goto(`${made.regulator.url}/regulator`)
  await expect(page.getByTestId('lodged-note')).toContainText(`on ${long(day(0))}`)
  await expect(text('outcome')).toHaveText(OUTCOME)
  await expect(page.getByRole('button', { name: 'I’ve lodged it with the OAIC' })).toHaveCount(0)

  // On the dashboard it now waits, and no longer needs the person.
  await page.goto('/dashboard')
  await expect(attentionRow(made.regulator.ref)).toHaveCount(0)
  await expect(page.getByTestId('count-needs-you')).toHaveText('2')
  await expect(page.getByTestId('count-waiting')).toHaveText('4')

  writeFileSync(
    m3Evidence('A-R6-regulator.log'),
    [
      `Not offered, and /regulator answers 404, for ${made.overdue.ref} and ${made.refused.ref} (complaint sent today, not overdue) and ${made.notOverdue.ref} (no complaint).`,
      `${ref} (${LUSHA}): sent ${long(day(-70))}, complaint sent ${long(day(-31))}, its reply due ${long(day(-1))} → "Prepare your OAIC complaint" offered.`,
      'Sections, in order: Your name; Your contact details; The organisation you are complaining about; What happened and when; Your complaint to the organisation and its response; Reference numbers; Action the organisation has taken; The outcome you want; The organisation’s ABN.',
      'Copy on a section, the saved outcome, "Copy everything" and the text file (equal to the copied text, no request to the server) were checked.',
      `Form link href: ${OAIC_FORM} (target _blank, rel noreferrer noopener). Read, not followed.`,
      `Dispute-scheme link href: ${OAIC_LODGE_PAGE}`,
      'A lodging date before the complaint was refused. "I\'ve lodged it with the OAIC" today → state "Escalated", event "escalated".',
      '',
    ].join('\n')
  )
})

test('A1: "Correct the sent date" moves the sent and due dates of a request with nothing recorded since, and the timeline says so', async () => {
  await openRequest(made.notOverdue)
  await page.getByRole('button', { name: 'Correct the sent date' }).click()
  const date = page.getByLabel('The day you sent it')
  await expect(date).toHaveValue(iso(day(-29)))

  // The rules of the sent date apply.
  await date.fill(iso(day(3)))
  await page.getByRole('button', { name: 'Save the corrected date' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The sent date cannot be in the future.' })).toBeVisible()

  await date.fill(iso(day(-27)))
  await page.getByRole('button', { name: 'Save the corrected date' }).click()
  await expect(timelineLabels()).toHaveText([
    'You prepared this request',
    'You sent the letter',
    `You corrected the sent date from ${long(day(-29))} to ${long(day(-27))}`,
  ])
  await expect(state()).toHaveText('Sent')
  expect(query(`SELECT sent_at, due_at FROM requests WHERE id = '${made.notOverdue.id}'`)).toEqual([
    { sent_at: iso(day(-27)), due_at: iso(day(3)) },
  ])
  await page.screenshot({ path: m3Evidence('A1-sent-date-corrected.png'), fullPage: true })

  // Once something later is recorded, the date stays: the button is not offered on a request with a reply.
  await openRequest(made.answered)
  await expect(page.getByRole('button', { name: 'Correct the sent date' })).toHaveCount(0)
})

test('a web-form request with no address for a written complaint says so and makes no letter', async () => {
  const form = await sendRequest(page, EXPERIAN, {}, 31)
  await openRequest(form)
  const note = page.getByTestId('complaint-no-address')
  await expect(note).toContainText(`There is no address for a written complaint to ${EXPERIAN}.`)
  // It points to the company's privacy policy: the page the entry was read from.
  const policy = query<{ data: string }>("SELECT data FROM brokers WHERE slug = 'experian-au'")
  const source = (JSON.parse(policy[0].data) as { verification: { source_url: string } }).verification.source_url
  await expect(note.getByRole('link')).toHaveAttribute('href', source)
  await expect(note.getByRole('link')).toHaveAttribute('rel', 'noreferrer noopener')
  await expect(page.getByRole('button', { name: /^Prepare a complaint to/ })).toHaveCount(0)
  expect((await page.goto(`${form.url}/complaint`))?.status()).toBe(404)
  await openRequest(form)
  await page.screenshot({ path: m3Evidence('A3-web-form-no-address-for-complaint.png'), fullPage: true })
})

test('A-R9: the Do Not Call Register action shows with its link; marking it done with a date survives a restart', async () => {
  await page.goto('/dashboard')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Other actions' }).click()
  await expect(page).toHaveURL(/\/other-actions$/)
  await expect(page.getByRole('heading', { name: 'Other things you can do' })).toBeVisible()

  const action = page.locator('[data-testid="one-off-action"][data-action="do-not-call-register"]')
  await expect(page.getByTestId('one-off-action')).toHaveCount(1)
  await expect(action.getByRole('heading', { name: 'Do Not Call Register' })).toBeVisible()
  await expect(action.getByTestId('action-summary')).toHaveText(
    'The Do Not Call Register is run by the ACMA. Registering an Australian number that you use for private or domestic purposes is free, and you do it once: a number stays registered until it is removed. It opts the number out of most unsolicited telemarketing calls. Telemarketers have 30 days to recognise a registration.'
  )
  const link = action.getByTestId('action-link')
  await expect(link).toHaveAttribute('href', DNC_LINK)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noreferrer noopener')
  await expect(action.getByTestId('action-source')).toHaveAttribute('href', DNC_SOURCE)
  await expect(action).toContainText('Read on 1 December 2026')
  await page.screenshot({ path: m3Evidence('A-R9a-do-not-call-register.png'), fullPage: true })

  // A date in the future is refused.
  const done = action.getByRole('button', { name: /^I’ve done this/ })
  await expect(done).toBeEnabled()
  await action.getByLabel('Date you did it').fill(iso(day(3)))
  await done.click()
  await expect(action.getByRole('alert')).toHaveText('The date cannot be in the future.')

  // Done four days ago.
  await action.getByLabel('Date you did it').fill(iso(day(-4)))
  await done.click()
  await expect(action.getByTestId('action-done')).toHaveText(`Done on ${long(day(-4))}.`)
  await page.screenshot({ path: m3Evidence('A-R9b-marked-done.png'), fullPage: true })

  // Sealed: one settings row, and neither the action nor the day is readable in the file.
  const rows = query<{ key: string; value: string | null; sealed: string | null }>(
    "SELECT key, value, sealed FROM settings WHERE key LIKE 'one_off_actions:%'"
  )
  expect(rows).toHaveLength(1)
  expect(rows[0].value).toBeNull()
  expect(rows[0].sealed).toMatch(/^s1\./)
  for (const bytes of dataFiles()) {
    for (const secret of ['do-not-call', 'Do Not Call', iso(day(-4))]) expect(holdsText(bytes, secret), secret).toBe(false)
  }

  // It survives a restart of the server.
  await app.restart()
  await page.goto('/other-actions')
  await expect(page).toHaveURL(/\/unlock$/)
  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goto('/other-actions')
  await expect(action.getByTestId('action-done')).toHaveText(`Done on ${long(day(-4))}.`)
  await page.screenshot({ path: m3Evidence('A-R9c-still-done-after-restart.png'), fullPage: true })

  // And so does the rest: the timeline and its note, the complaint, the escalated request.
  await openRequest(made.answered)
  await expect(page.getByTestId('timeline-note').first()).toHaveText(ACK_NOTE)
  await openRequest(made.regulator)
  await expect(state()).toHaveText('Escalated')
  await page.goto(`${made.overdue.url}/complaint`)
  await expect(page.getByTestId('sent-letter-body')).toContainText('I am writing to make a privacy complaint')

  writeFileSync(
    m3Evidence('A-R9-do-not-call-register.log'),
    [
      '/other-actions lists one action for Australia: Do Not Call Register.',
      `Link href: ${DNC_LINK} (target _blank, rel noreferrer noopener). Source href: ${DNC_SOURCE}. Read, not followed.`,
      `Marked done on ${long(day(-4))} (a date in the future was refused first).`,
      `Stored as one settings row with a sealed value (${rows[0].key.replace(/:.*/, ':<profile id>')}); neither the action's name nor the date is readable in the database file.`,
      'Server stopped and started again; unlocked with the passphrase; the action still shows as done on that day.',
      'The timeline note, the sent complaint and the escalated request were also intact after the restart.',
      '',
    ].join('\n')
  )
})

test('fix round I5: dates run forward: a complaint dated before the request was overdue, and a refusal dated before the complaint, are refused and do not open the OAIC step', async () => {
  // Sent 40 days ago: its answer was due 10 days ago, so it has been overdue since 9 days ago.
  const request = await sendRequest(page, ZOOMINFO, {}, 40)
  await openRequest(request)
  await prepareComplaint(page, ZOOMINFO)
  const stored = () =>
    query<{ status: string; complaint_sent_at: string | null; complaint_due_at: string | null; events: number }>(
      `SELECT status, complaint_sent_at, complaint_due_at,
              (SELECT COUNT(*) FROM request_events e WHERE e.request_id = r.id) AS events
         FROM requests r WHERE id = '${request.id}'`
    )[0]
  const regulatorPage = async () => (await page.request.get(`${request.url}/regulator`)).status()

  // 1. The complaint recorded as sent on the request's own day, then on the day its answer was due.
  const sendIt = page.getByRole('button', { name: 'I’ve sent the complaint' })
  // The part of the editor that records the complaint as sent (since M3c the whole editor is a group too).
  const complaintAlert = page.getByRole('group', { name: 'After you have sent the complaint' }).getByRole('alert')
  const tooEarly = `The complaint cannot have been sent before ${long(day(-9))}: until then the organisation still had time to answer your request.`
  await page.getByLabel('Date sent').fill(iso(day(-40)))
  await sendIt.click()
  await expect(complaintAlert).toHaveText(tooEarly)
  await expect(page).toHaveURL(`${request.url}/complaint`)
  expect(stored()).toEqual({ status: 'sent', complaint_sent_at: null, complaint_due_at: null, events: 2 })
  await page.screenshot({ path: m3FixEvidence('I5a-complaint-on-the-requests-own-day-refused.png'), fullPage: true })

  await page.getByLabel('Date sent').fill(iso(day(-10)))
  await sendIt.click()
  await expect(sendIt).toBeEnabled()
  await expect(complaintAlert).toHaveText(tooEarly)
  expect(stored()).toEqual({ status: 'sent', complaint_sent_at: null, complaint_due_at: null, events: 2 })
  expect(await regulatorPage()).toBe(404)

  // The first overdue day is accepted. Its answer is then due in 21 days: nothing for the regulator yet.
  await sendComplaint(page, 9)
  await expect(page.getByTestId('complaint-status')).toContainText(
    `Complaint sent ${long(day(-9))}, reply due ${long(day(21))}`
  )
  await expect(page.getByTestId('regulator-offer')).toHaveCount(0)
  expect(await regulatorPage()).toBe(404)

  // 2. A refusal dated the day before the complaint.
  const form = replyForm()
  await expect(form.getByRole('button', { name: 'Record it' })).toBeEnabled()
  await form.getByRole('radio', { name: /^They refused/ }).check()
  await form.getByLabel('Date it happened').fill(iso(day(-10)))
  await form.getByRole('button', { name: 'Record it' }).click()
  const beforeLatest = `The date cannot be before the latest thing already recorded on this request (${long(day(-9))}). The same day is fine.`
  await expect(form.getByRole('alert')).toHaveText(beforeLatest)
  await expect(state()).toHaveText('Sent')
  await expect(page.getByTestId('regulator-offer')).toHaveCount(0)
  await expect(timelineLabels()).toHaveText(['You prepared this request', 'You sent the letter', 'You sent them your complaint'])
  expect(stored()).toMatchObject({ status: 'sent', events: 3 })
  expect(await regulatorPage()).toBe(404)
  await page.screenshot({ path: m3FixEvidence('I5b-refusal-dated-before-the-complaint-refused.png'), fullPage: true })

  // 3. The same refusal dated the day of the complaint is an answer to it, and opens the regulator's step.
  await recordReply(page, 'They refused', { daysAgo: 9, note: 'They say the complaint changes nothing.' })
  await expect(state()).toHaveText('Refused')
  await expect(page.getByTestId('regulator-offer')).toContainText(`${ZOOMINFO} answered your complaint without resolving it.`)
  await page.getByRole('link', { name: 'Prepare your OAIC complaint' }).click()
  await expect(page).toHaveURL(`${request.url}/regulator`)
  const happened = await section('happened').innerText()
  const order = [
    `On ${long(day(-40))} I sent ${ZOOMINFO} a request`,
    `On ${long(day(-9))} I sent it a written privacy complaint about this`,
    `On ${long(day(-9))} it responded to my complaint, and its response does not resolve it.`,
  ].map((sentence) => happened.indexOf(sentence))
  expect(order.every((at) => at >= 0)).toBe(true)
  expect([...order].sort((a, b) => a - b)).toEqual(order)
  await page.screenshot({ path: m3FixEvidence('I5c-refusal-on-the-complaints-day-opens-the-oaic-step.png'), fullPage: true })

  writeFileSync(
    m3FixEvidence('I5-dates-run-forward.log'),
    [
      `${request.ref} (${ZOOMINFO}): sent ${long(day(-40))}, answer due ${long(day(-10))}, overdue from ${long(day(-9))}. A "no response" complaint was prepared.`,
      `"I've sent the complaint" dated ${long(day(-40))} (the request's own day) → "${tooEarly}"`,
      `"I've sent the complaint" dated ${long(day(-10))} (the day the answer was due) → the same message.`,
      'After both: no complaint date in the database, two events, /regulator answers 404.',
      `Dated ${long(day(-9))} → accepted: "Complaint sent ${long(day(-9))}, reply due ${long(day(21))}"; no OAIC offer, /regulator 404.`,
      `"They refused" dated ${long(day(-10))}, the day before the complaint → "${beforeLatest}"`,
      'After it: state still "Sent", three events, no OAIC offer, /regulator 404.',
      `"They refused" dated ${long(day(-9))}, the day of the complaint → recorded; state "Refused"; "Prepare your OAIC complaint" is offered and its text gives the request, the complaint and the response in that order.`,
      '',
    ].join('\n')
  )
})

test('fix round I2: a "no response" complaint written before a reply is recorded cannot be sent afterwards; the page says why and offers a new one', async () => {
  // Sent 35 days ago and overdue. The complaint is written while nothing has come back.
  const request = await sendRequest(page, APOLLO, {}, 35)
  await openRequest(request)
  await prepareComplaint(page, APOLLO)
  const body = page.getByLabel('Complaint', { exact: true })
  await expect(body).toHaveValue(/I have not received a response\./)
  await expect(page.getByTestId('complaint-stale')).toHaveCount(0)
  // A second tab keeps this page as it is now, with its "I've sent the complaint" button (see below).
  const olderTab = await context.newPage()
  await olderTab.goto(`${request.url}/complaint`)
  await expect(olderTab.getByRole('button', { name: 'I’ve sent the complaint' })).toBeEnabled()

  // Before it is sent, a reply arrives and is recorded. The request's page says what that means for the draft.
  await openRequest(request)
  await expect(page.getByTestId('complaint-draft-stale')).toHaveCount(0)
  await recordReply(page, 'They acknowledged it', { daysAgo: 1, note: 'A late reply from the quokka desk.' })
  await expect(page.getByTestId('complaint-draft-stale')).toContainText('A reply was recorded after it was written.')
  await page.screenshot({ path: m3FixEvidence('I2a-request-page-says-the-draft-is-out-of-date.png'), fullPage: true })

  // The complaint's page says so too, and the server refuses to record it as sent.
  await page.getByRole('link', { name: 'Open the complaint' }).click()
  await expect(page).toHaveURL(`${request.url}/complaint`)
  const notice = page.getByTestId('complaint-stale')
  await expect(notice).toContainText('A reply was recorded after this complaint was written.')
  await expect(notice).toContainText(`You recorded “They acknowledged it”, dated ${long(day(-1))}.`)
  await expect(notice).toContainText('it can no longer be recorded as sent')
  const startAgain = notice.getByRole('button', { name: 'Discard it and prepare a new one' })
  await expect(startAgain).toBeEnabled()
  await expect(body).toHaveValue(/I have not received a response\./)

  // Since M3c the page of a complaint that is out of date no longer offers to record it as sent.
  await expect(page.getByRole('button', { name: 'I’ve sent the complaint' })).toHaveCount(0)
  await expect(page.getByLabel('Date sent')).toHaveCount(0)

  // The tab that was opened before the reply still has the button. The server refuses it.
  const refusal =
    'A reply was recorded after this complaint was written, so what the complaint says about their response is out of date. It cannot be recorded as sent. Discard it and prepare a new one.'
  await olderTab.getByRole('button', { name: 'I’ve sent the complaint' }).click()
  await expect(olderTab.getByRole('group', { name: 'After you have sent the complaint' }).getByRole('alert')).toHaveText(refusal)
  await expect(olderTab).toHaveURL(`${request.url}/complaint`)
  await olderTab.close()
  expect(
    query(
      `SELECT status, complaint_sent_at, (SELECT COUNT(*) FROM request_events e WHERE e.request_id = r.id) AS events
         FROM requests r WHERE id = '${request.id}'`
    )
  ).toEqual([{ status: 'acknowledged', complaint_sent_at: null, events: 3 }])
  await page.screenshot({ path: m3FixEvidence('I2b-stale-complaint-notice-and-refusal.png'), fullPage: true })

  // Discard it and prepare a new one: the new complaint answers the reply.
  await startAgain.click()
  await expect(page).toHaveURL(request.url)
  await expect(page.getByTestId('complaint-draft')).toHaveCount(0)
  const reason = 'An acknowledgement is not an answer to my request.'
  await prepareComplaint(page, APOLLO, reason)
  await expect(body).toHaveValue(
    new RegExp(`You responded on ${long(day(-1))}, but your response does not resolve my request: ${reason.replace(/\./g, '\\.')}`)
  )
  expect(await body.inputValue()).not.toContain('I have not received a response')
  await expect(page.getByTestId('complaint-stale')).toHaveCount(0)
  await page.screenshot({ path: m3FixEvidence('I2c-new-complaint-answers-the-reply.png'), fullPage: true })
  await sendComplaint(page, 0)
  await expect(page.getByTestId('complaint-status')).toContainText(`Complaint sent ${long(day(0))}, reply due ${long(day(30))}`)

  writeFileSync(
    m3FixEvidence('I2-no-stale-complaint.log'),
    [
      `${request.ref} (${APOLLO}): sent ${long(day(-35))}, overdue. A complaint was prepared: "I have not received a response."`,
      `Then "They acknowledged it" was recorded, dated ${long(day(-1))}. The request's page: "A reply was recorded after it was written. What it says about their response is out of date, so it can no longer be recorded as sent."`,
      `The complaint's page: "A reply was recorded after this complaint was written. You recorded “They acknowledged it”, dated ${long(day(-1))}. ..." with "Discard it and prepare a new one".`,
      `That page no longer offers "I've sent the complaint" (since M3c). Pressed in a tab opened before the reply was recorded → "${refusal}"`,
      'After it: no complaint date in the database, three events, state "Acknowledged".',
      `"Discard it and prepare a new one" → back on the request, which asks for a reason; the new complaint reads "You responded on ${long(day(-1))}, but your response does not resolve my request: ${reason}" and was then recorded as sent today.`,
      '',
    ].join('\n')
  )
})

test('fix round I1: a letter sent after the profile was edited is recorded with what the letter carried, and so is its complaint; the draft says the details changed and can be written again', async () => {
  // The profile's address since A-R7, which both letters are written with, and the one it is changed to afterwards.
  const letterAddress = `${NEW_STREET}, Paddington QLD 4064, Australia`
  const laterStreet = '7 Bottlebrush Lane'
  const laterAddress = `${laterStreet}, Paddington QLD 4064, Australia`
  const inLetter = `Name:${FULL_NAME}Email:${PERSONA.email}Address:${letterAddress}`
  // By its role: the question the notice asks is a group whose label also has "letter" in it.
  const letter = page.getByRole('textbox', { name: 'Letter' })
  const notice = page.getByTestId('details-changed')

  const asIs = await prepareRequest(page, DOMAIN, { kind: /^Give access/, disclose: [letterAddress] })
  const asIsRef = (await page.getByTestId('request-ref').innerText()).trim()
  expect(await letter.inputValue()).toContain(`\nAddress: ${letterAddress}\n`)
  await expect(page.getByTestId('disclosed-details')).toHaveText(inLetter)
  await expect(page.getByTestId('disclosed-basis')).toContainText('These are the details in the letter, as they were when it was written.')
  await expect(notice).toHaveCount(0)
  const again = await prepareRequest(page, ZOOMINFO, { kind: /^Give access/, disclose: [letterAddress] })
  const againRef = (await page.getByTestId('request-ref').innerText()).trim()
  await expect(notice).toHaveCount(0)

  // After both letters were written, the address on the profile changes.
  await page.goto('/profile')
  const addresses = page.getByRole('region', { name: 'Addresses', exact: true })
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  const first = addresses.getByRole('group', { name: 'Address 1' })
  await expect(first.getByLabel('Street address')).toHaveValue(NEW_STREET)
  await first.getByLabel('Street address').fill(laterStreet)
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  await expect(addresses.getByRole('listitem').first()).toContainText(laterStreet)

  // 1. The first draft says so, shows both, and still carries what it was written with.
  await page.goto(asIs)
  await expect(notice).toContainText('Your details have changed since this letter was written.')
  await expect(notice.getByTestId('details-in-letter')).toContainText(`Address: ${letterAddress}`)
  await expect(notice.getByTestId('details-now')).toContainText(`Address: ${laterAddress}`)
  await expect(notice).toContainText('You can send the letter as it is')
  await expect(page.getByTestId('disclosed-details')).toHaveText(inLetter)
  expect(await letter.inputValue()).toContain(`\nAddress: ${letterAddress}\n`)
  expect(await letter.inputValue()).not.toContain('Bottlebrush')
  await expect(notice.getByRole('button', { name: 'Write the letter again with my current details' })).toBeEnabled()
  await page.screenshot({ path: m3FixEvidence('I1a-draft-says-details-changed.png'), fullPage: true })

  // Sent as it is, 31 days ago. The record is what the letter carried, not the profile as it is now.
  const sentBox = page.getByLabel('Date sent')
  await expect(async () => {
    await sentBox.fill(iso(day(-31)), { timeout: 2000 })
    await page.getByRole('button', { name: 'I’ve sent it' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()
  await page.goto(asIs)
  await expect(state()).toHaveText('Sent')
  await expect(page.getByTestId('disclosed-details')).toHaveText(inLetter)
  await expect(page.getByTestId('disclosed-basis')).toContainText('These are the details the letter carried, kept from when it was written')
  await expect(page.getByTestId('sent-letter-body')).toContainText(`Address: ${letterAddress}`)
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('main')).not.toContainText('Bottlebrush')
  await page.screenshot({ path: m3FixEvidence('I1b-sent-record-is-what-the-letter-carried.png'), fullPage: true })

  // And so is the complaint built from that record.
  await prepareComplaint(page, DOMAIN)
  const complaint = await page.getByLabel('Complaint', { exact: true }).inputValue()
  expect(complaint).toContain(`Name: ${FULL_NAME}\nEmail: ${PERSONA.email}\nAddress: ${letterAddress}\n\nI am writing to make a privacy complaint`)
  expect(complaint).not.toContain('Bottlebrush')
  await expect(page.getByTestId('disclosed-details')).toHaveText(inLetter)
  await expect(page.getByRole('main')).not.toContainText('Bottlebrush')
  await page.screenshot({ path: m3FixEvidence('I1c-complaint-carries-the-letters-details.png'), fullPage: true })

  // 2. The second draft, with wording of the person's own, is written again with the current details.
  await page.goto(again)
  await expect(notice).toContainText('Your details have changed since this letter was written.')
  const own = 'P.S. Please answer by email, not by post.'
  await letter.fill(`${await letter.inputValue()}\n\n${own}`)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()
  await expect(page.getByTestId('changed-wording-notice')).toBeVisible()

  await notice.getByRole('button', { name: 'Write the letter again with my current details' }).click()
  // It says what is lost before anything is changed.
  await expect(notice).toContainText('Any changes you made to the wording are lost and cannot be brought back.')
  expect(await letter.inputValue()).toContain(own)
  await page.screenshot({ path: m3FixEvidence('I1d-write-again-says-what-is-lost-first.png'), fullPage: true })
  await notice.getByRole('button', { name: 'Yes, write it again' }).click()

  await expect(notice).toHaveCount(0)
  await expect(letter).toHaveValue(new RegExp(`\nAddress: ${laterAddress}\n`))
  const rewritten = await letter.inputValue()
  expect(rewritten).not.toContain(own)
  expect(rewritten).not.toContain(NEW_STREET)
  expect(rewritten.startsWith(`${long(day(0))}\n`)).toBe(true)
  expect(rewritten).toContain(`Please quote reference ${againRef} in your reply.`)
  await expect(page.getByTestId('changed-wording-notice')).toHaveCount(0)
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Address:${laterAddress}`
  )
  await expect(page.getByTestId('request-ref')).toHaveText(againRef)
  await expect(state()).toHaveText('Draft')
  // It is the stored letter, not only what the page shows.
  await page.reload()
  await expect(letter).toHaveValue(rewritten)
  await expect(notice).toHaveCount(0)
  await page.screenshot({ path: m3FixEvidence('I1e-letter-written-again-with-current-details.png'), fullPage: true })

  // Neither address, in either letter or list, is readable in the database file.
  for (const bytes of dataFiles()) {
    for (const secret of ['Wattle', 'Bottlebrush', 'answer by email']) expect(holdsText(bytes, secret), secret).toBe(false)
  }

  writeFileSync(
    m3FixEvidence('I1-as-sent-record-is-the-letters.log'),
    [
      `Two letters were written while the profile's address was "${letterAddress}": ${asIsRef} (${DOMAIN}) and ${againRef} (${ZOOMINFO}), each with the address ticked.`,
      `The profile's address was then changed to "${laterAddress}" on /profile.`,
      `${asIsRef}, still a draft: "Your details have changed since this letter was written." The letter has "Address: ${letterAddress}"; "Your profile has now" "Address: ${laterAddress}".`,
      `${asIsRef} recorded as sent as it was (dated ${long(day(-31))}): "Details this request disclosed" is ${inLetter}; the letter says the same; "Bottlebrush" is nowhere on the page.`,
      `The complaint prepared for ${asIsRef} lists "Address: ${letterAddress}" and not the new address.`,
      `${againRef}: its wording was edited and saved, then "Write the letter again with my current details" → the page said "Any changes you made to the wording are lost and cannot be brought back." → "Yes, write it again".`,
      `After it: the letter is the template's again, dated ${long(day(0))}, with "Address: ${laterAddress}"; the person's own sentence is gone; the list shows the new address; same reference, still a draft; unchanged after a reload.`,
      '',
    ].join('\n')
  )
})

test('nothing in these checks left the app', async () => {
  expect(outside).toEqual([])
  const log = readFileSync(app.logPath, 'utf8')
  for (const secret of [
    PERSONA.lastName,
    PERSONA.email,
    'Banksia',
    'Wattle',
    'wombat',
    'marketing letters still arrive',
    'say sorry in writing',
    'complaint changes nothing',
    'Bottlebrush',
    'quokka desk',
    'not an answer to my request',
    '491570156',
  ]) {
    expect(log, secret).not.toContain(secret)
  }
  // No address in the app carries anything about the person: IDs only.
  expect(page.url()).not.toContain(PERSONA.lastName)
  writeFileSync(
    m3Evidence('A-no-outside-requests.log'),
    'During A-R1 to A-R9 the browser asked for nothing outside the app (the OAIC form, the OAIC pages, the Do Not Call Register and the brokers\' sites were read as href values and never opened), and the server log holds none of the persona, the notes, the reason or the outcome.\n'
  )
})
