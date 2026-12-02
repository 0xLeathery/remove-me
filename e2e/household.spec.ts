/**
 * M3c runtime checklist, Part B: B-R1 to B-R5, through the real pages.
 *
 * - B-R1: Marigold is added as a second person. Her broker list, requests
 *   and dashboard are her own; switching back shows Zebediah's.
 * - B-R2: while Marigold is active, the address of one of Zebediah's
 *   requests answers 404, and a server action sent with his request's ID
 *   changes nothing: from a tab still showing his request it is refused
 *   because the page was for someone else (M3c fix round), and the same
 *   request sent as a page of hers would send it finds no such request.
 * - B-R3: "Everyone" on the dashboard counts both people's requests and
 *   names the person on each row; following a row switches person.
 * - B-R5: after both people have requests, replies and a complaint, neither
 *   person's names, emails, phone digits or streets are in the database
 *   file, the log, an address, a cookie or the browser's storage.
 * - B-R4: removing Marigold needs her first name typed, removes her rows
 *   and none of Zebediah's; the last person cannot be removed.
 *
 * B-R6 (check again later) is in `e2e/recheck.spec.ts`.
 *
 * One server with the registry as shipped. Only the two fake personas are
 * typed in. Nothing here contacts a broker or any other site: the last
 * test fails if the browser asked for anything outside the app.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test'
import {
  BASE_URL,
  M3C_EVIDENCE_DIR,
  PASSPHRASE,
  PERSONA,
  SECOND_PERSONA,
  VERIFIED_BROKERS,
  m3cEvidence,
  startApp,
  type AppServer,
} from './support/app'
import {
  activePerson,
  addPerson,
  completeOnboarding,
  day,
  iso,
  long,
  personList,
  prepareComplaint,
  prepareRequest,
  recordReply,
  sendComplaint,
  sendRequest,
  setUpVault,
  switchPerson,
  type SentRequest,
} from './support/flows'

test.describe.configure({ mode: 'serial' })
// Each test walks through many pages as two people.
test.setTimeout(240_000)

const EQUIFAX = 'Equifax Australia Marketing Services'
const QUANTIUM = 'Quantium'

const ZEB = PERSONA.firstName
const MARI = SECOND_PERSONA.firstName
const HIS_ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'
const HER_ADDRESS = '7 Wattle Lane, Newtown NSW 2042, Australia'
const HIS_NOTE = 'They wrote to the Banksia Street address to say they had it.'
const HER_NOTE = 'A reply came to the Wattle Lane address.'

/** What must never be readable outside the vault: each person's own details, and what they wrote. */
const HIS_SECRETS = [
  PERSONA.firstName,
  PERSONA.lastName,
  'Ashgrove',
  PERSONA.email,
  PERSONA.oldEmail,
  PERSONA.mobileE164,
  '491570156',
  '491 570 156',
  'Banksia',
  PERSONA.address.locality,
]
const HER_SECRETS = [
  SECOND_PERSONA.firstName,
  SECOND_PERSONA.email,
  SECOND_PERSONA.mobileE164,
  '491570157',
  '491 570 157',
  'Wattle',
  SECOND_PERSONA.address.locality,
]

let app: AppServer
let context: BrowserContext
let page: Page
/** Every address the browser asked for outside the app. Must stay empty. */
const outside: string[] = []
/** Every address the browser asked the app for, with what it posted. */
const asked: string[] = []

const his: { sent?: SentRequest; draftUrl?: string; draftRef?: string } = {}
const hers: { sent?: SentRequest } = {}

function watch(target: BrowserContext): void {
  target.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
    else asked.push(url)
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

function holdsText(haystack: Buffer, needle: string): boolean {
  const utf16le = Buffer.from(needle, 'utf16le')
  const utf16be = Buffer.from(utf16le).swap16()
  return haystack.includes(Buffer.from(needle, 'utf8')) || haystack.includes(utf16le) || haystack.includes(utf16be)
}

/** Every file in the data directory, as bytes. */
function dataFiles(): Buffer[] {
  return readdirSync(app.dataDir).map((name) => readFileSync(join(app.dataDir, name)))
}

/**
 * Changes where a profile says its person lives, in the database file
 * itself. Only for the one check the app's own form cannot make (it offers
 * one country): the column is readable, so nothing sealed is touched.
 */
function setJurisdiction(profileId: string, jurisdiction: string): void {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'))
  try {
    db.prepare('UPDATE profiles SET jurisdiction = ? WHERE id = ?').run(jurisdiction, profileId)
  } finally {
    db.close()
  }
}

/** The profile IDs, in the order the people were created. */
function profileIds(): string[] {
  return query<{ id: string }>('SELECT id FROM profiles ORDER BY created_at, rowid').map((row) => row.id)
}

/** Every row that is one person's, to compare before and after. */
function rowsOf(profileId: string): string {
  return JSON.stringify([
    query('SELECT * FROM profiles WHERE id = ?', profileId),
    query('SELECT * FROM identifiers WHERE profile_id = ? ORDER BY id', profileId),
    query('SELECT * FROM requests WHERE profile_id = ? ORDER BY id', profileId),
    query(
      'SELECT e.* FROM request_events e JOIN requests r ON r.id = e.request_id WHERE r.profile_id = ? ORDER BY e.id',
      profileId
    ),
    query('SELECT * FROM settings WHERE key = ?', `one_off_actions:${profileId}`),
  ])
}

const refsShown = async (target: Page = page) =>
  (await target.getByTestId('request-row').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-ref')))).sort()
const count = (name: string, target: Page = page) => target.getByTestId(`count-${name}`)
const card = (name: string) => page.getByRole('region', { name, exact: true })
const letterBox = (target: Page) => target.getByRole('textbox', { name: 'Letter' })

/**
 * Keeps a tab from noticing that the session has switched person: every
 * status check it makes from now on gets the answer its first one got.
 * This is the tab "left open that has not looked yet", held in that moment
 * so that what the server does with its forms can be seen.
 */
async function holdAsItIs(target: Page): Promise<void> {
  const first = await target.request.get('/vault/status')
  const body = await first.text()
  await target.route('**/vault/status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }))
}

/** What a page answers when it was rendered for someone the session no longer works on. */
const OTHER_PERSON = 'You switched to another person in this vault. This page was for someone else, so nothing was saved.'

/** The next server-action request the page sends (a POST that names an action). */
function nextAction(target: Page): Promise<Request> {
  return target.waitForRequest((request) => request.method() === 'POST' && 'next-action' in request.headers())
}

/** The session's person mark as it is now: what a page rendered at this moment would send with its forms. */
async function currentMark(): Promise<string> {
  return JSON.parse(await (await page.request.get('/vault/status')).text()).person
}

/**
 * Sends a recorded server-action request again from `target`, as a page
 * rendered for the active person would send it: the same action and the
 * same fields (the request's ID among them), with the session's current
 * person mark in place of the one the first page held.
 */
async function sendAsCurrentPage(target: Page, recorded: Request, heldMark: string): Promise<string> {
  const headers = recorded.headers()
  const body = recorded.postDataBuffer()?.toString('latin1') ?? ''
  expect(body).toContain(heldMark)
  return target.evaluate(
    async ({ url, action, contentType, body }) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'next-action': action, accept: 'text/x-component', 'content-type': contentType },
        body: Uint8Array.from(body, (character) => character.charCodeAt(0)),
      })
      return response.text()
    },
    {
      url: new URL(recorded.url()).pathname,
      action: headers['next-action'],
      contentType: headers['content-type'],
      body: body.replaceAll(heldMark, await currentMark()),
    }
  )
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'household', evidenceDir: M3C_EVIDENCE_DIR })
  context = await browser.newContext({ baseURL: app.baseURL })
  watch(context)
  page = await context.newPage()
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

test('B-R1: Marigold is added as a second person; her brokers, requests and dashboard are her own, and switching back shows Zebediah’s', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'full')

  // One person: the header names him, and there is nothing to switch to.
  await expect(activePerson(page)).toHaveText(ZEB)
  await expect(personList(page)).toHaveCount(0)
  await expect(page.getByTestId('dashboard-tabs')).toHaveCount(0)

  his.sent = await sendRequest(page, EQUIFAX, { disclose: [HIS_ADDRESS] }, 40)
  his.draftUrl = await prepareRequest(page, QUANTIUM)
  his.draftRef = (await page.getByTestId('request-ref').innerText()).trim()

  await page.goto('/settings')
  await expect(page.getByTestId('people-row')).toHaveText([`${ZEB} (shown now)`])
  await expect(page.getByTestId('people-count')).toHaveText('1 of 8.')
  await expect(page.getByTestId('shared-vault-note')).toContainText('One passphrase opens everyone’s details.')
  await page.screenshot({ path: m3cEvidence('B-R1a-settings-one-person.png'), fullPage: true })

  await page.getByRole('link', { name: 'Add a person' }).click()
  await expect(page.getByRole('heading', { name: 'Add a person', level: 1 })).toBeVisible()
  await expect(page.getByTestId('shared-vault-note')).toContainText('Anyone who can unlock this vault')
  await page.screenshot({ path: m3cEvidence('B-R1b-add-a-person.png'), fullPage: true })
  await addPerson(page, SECOND_PERSONA)

  // She is the active person now, and her dashboard is empty.
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(personList(page)).toHaveValue(profileIds()[1])
  await expect(personList(page).locator('option')).toHaveText([ZEB, MARI])
  await expect(page.getByRole('main')).toContainText('No requests yet.')
  await expect(page.getByTestId('request-row')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('B-R1c-marigold-empty-dashboard.png'), fullPage: true })

  await page.goto('/requests')
  await expect(page.getByRole('main')).toContainText('Nothing has been prepared yet.')

  // Her profile holds her details and none of his.
  await page.goto('/profile')
  await expect(card('Name').getByTestId('profile-name')).toHaveText(`${MARI} ${SECOND_PERSONA.lastName}`)
  await expect(card('Where you live')).toContainText('New South Wales, Australia')
  await expect(card('Addresses')).toContainText(HER_ADDRESS)
  await expect(card('Email addresses')).toContainText(SECOND_PERSONA.email)
  const herProfile = await page.getByRole('main').innerText()
  for (const secret of HIS_SECRETS.filter((secret) => secret !== PERSONA.lastName)) expect(herProfile, secret).not.toContain(secret)
  await page.screenshot({ path: m3cEvidence('B-R1d-marigold-profile.png'), fullPage: true })

  // The broker list follows where the active person lives. The app's own form offers only Australia
  // today, so her profile is given another country in the database file for a moment (the place is
  // a readable column): her list is then empty, and his, on the same page, is as it was.
  const prepareLinks = page.getByRole('link', { name: /^Prepare request for / })
  await page.goto('/brokers')
  await expect(prepareLinks).toHaveCount(VERIFIED_BROKERS)
  setJurisdiction(profileIds()[1], 'NZ')
  await page.goto('/brokers')
  await expect(page.getByRole('main')).toContainText('No checked broker covers where your profile says you live yet.')
  await expect(prepareLinks).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('B-R1e-marigold-brokers-another-country.png'), fullPage: true })
  await switchPerson(page, ZEB)
  await expect(page).toHaveURL(/\/brokers$/)
  await expect(prepareLinks).toHaveCount(VERIFIED_BROKERS)
  await switchPerson(page, MARI)
  await expect(prepareLinks).toHaveCount(0)
  setJurisdiction(profileIds()[1], SECOND_PERSONA.jurisdiction)
  await page.goto('/brokers')
  await expect(prepareLinks).toHaveCount(VERIFIED_BROKERS)

  // Her own request to the broker he already wrote to: a draft of hers, offering her details and not his.
  await page.goto('/brokers')
  await page.getByRole('link', { name: `Prepare request for ${EQUIFAX}` }).click()
  await expect(page.getByRole('heading', { name: `Prepare a request to ${EQUIFAX}` })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: HER_ADDRESS })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: HIS_ADDRESS })).toHaveCount(0)
  const prepareText = await page.getByRole('main').innerText()
  for (const secret of HIS_SECRETS.filter((secret) => secret !== PERSONA.lastName)) expect(prepareText, secret).not.toContain(secret)
  await page.screenshot({ path: m3cEvidence('B-R1f-marigold-prepare-form.png'), fullPage: true })

  hers.sent = await sendRequest(page, EQUIFAX, { disclose: [HER_ADDRESS] }, 40)
  expect(hers.sent.ref).not.toBe(his.sent.ref)
  await page.goto(hers.sent.url)
  await expect(page.getByTestId('disclosed-details')).toContainText(`${MARI} ${SECOND_PERSONA.lastName}`)
  await expect(page.getByTestId('disclosed-details')).toContainText(HER_ADDRESS)
  const herRequest = await page.getByRole('main').innerText()
  for (const secret of HIS_SECRETS.filter((secret) => secret !== PERSONA.lastName)) expect(herRequest, secret).not.toContain(secret)

  // Her dashboard and her list: her one request.
  await page.goto('/dashboard')
  await expect(page.getByTestId('dashboard-tabs').getByRole('link')).toHaveText([MARI, 'Everyone'])
  await expect(count('drafts')).toHaveText('0')
  await expect(count('needs-you')).toHaveText('1')
  expect(await refsShown()).toEqual([hers.sent.ref])
  await page.screenshot({ path: m3cEvidence('B-R1g-marigold-dashboard.png'), fullPage: true })
  await page.goto('/requests')
  expect(await refsShown()).toEqual([hers.sent.ref])

  // Switching back, from the list of requests, shows the same list for him. No address names a person.
  await switchPerson(page, ZEB)
  await expect(page).toHaveURL(/\/requests$/)
  expect(await refsShown()).toEqual([his.sent.ref, his.draftRef].sort())
  await page.screenshot({ path: m3cEvidence('B-R1h-zebediah-requests-after-switch.png'), fullPage: true })
  await page.goto('/dashboard')
  await expect(count('drafts')).toHaveText('1')
  await expect(count('needs-you')).toHaveText('1')
  expect(await refsShown()).toEqual([his.sent.ref, his.draftRef].sort())
  await page.screenshot({ path: m3cEvidence('B-R1i-zebediah-dashboard.png'), fullPage: true })

  // "Other actions" are each person's own: he marks the register as done, and hers is not.
  await page.goto('/other-actions')
  const action = page.locator('[data-testid="one-off-action"][data-action="do-not-call-register"]')
  await expect(action.getByRole('button', { name: /^I’ve done this/ })).toBeEnabled()
  await action.getByLabel('Date you did it').fill(iso(day(-4)))
  await action.getByRole('button', { name: /^I’ve done this/ }).click()
  await expect(action.getByTestId('action-done')).toHaveText(`Done on ${long(day(-4))}.`)
  await switchPerson(page, MARI)
  await expect(page).toHaveURL(/\/other-actions$/)
  await expect(action.getByTestId('action-done')).toHaveCount(0)
  await expect(action.getByRole('button', { name: /^I’ve done this/ })).toBeVisible()
  await page.screenshot({ path: m3cEvidence('B-R1j-marigold-other-actions-not-done.png'), fullPage: true })

  // The choice is in the server's memory only: after a restart and an unlock it is the first person again.
  await app.restart()
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/unlock$/)
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(activePerson(page)).toHaveText(ZEB)
  expect(await refsShown()).toEqual([his.sent.ref, his.draftRef].sort())

  const [zebId, mariId] = profileIds()
  expect(query('SELECT profile_id, COUNT(*) AS requests FROM requests GROUP BY profile_id ORDER BY 2 DESC')).toEqual([
    { profile_id: zebId, requests: 2 },
    { profile_id: mariId, requests: 1 },
  ])
  writeFileSync(
    m3cEvidence('B-R1-two-people.log'),
    [
      `Vault set up with ${ZEB} (Queensland): a request to ${EQUIFAX} recorded as sent ${long(day(-40))} (${his.sent.ref}) and a draft to ${QUANTIUM} (${his.draftRef}).`,
      'Header with one person: his first name, no list. Settings: "Zebediah (shown now)", "1 of 8.", and the sentence that one passphrase opens everyone’s details.',
      `"Add a person" → the wizard → ${MARI} (New South Wales) saved; the header’s list then held Zebediah and Marigold with Marigold chosen.`,
      'As Marigold: the dashboard said "No requests yet.", /requests "Nothing has been prepared yet.", /profile showed her name, place, address and email and none of his details.',
      `Her place set to another country (NZ) in the database file, because the app’s own form offers only Australia: /brokers said "No checked broker covers where your profile says you live yet." (0 of ${VERIFIED_BROKERS}); switched to Zebediah on the same page: ${VERIFIED_BROKERS} brokers; back to her: 0. Set back to AU-NSW: ${VERIFIED_BROKERS}.`,
      `Her prepare form for ${EQUIFAX} offered "${HER_ADDRESS}" and not "${HIS_ADDRESS}"; her request ${hers.sent.ref} (sent ${long(day(-40))}) discloses her name and address.`,
      `Her dashboard and /requests listed ${hers.sent.ref} only. Switched to Zebediah from /requests: stayed on /requests, which listed ${his.sent.ref} and ${his.draftRef} only; his dashboard: 1 draft, 1 needing him.`,
      'Zebediah marked the Do Not Call Register as done; on the same page for Marigold it was not done.',
      'After a restart and an unlock the active person was Zebediah again (the first profile created).',
      `requests rows by profile: ${zebId.slice(0, 8)}… 2, ${mariId.slice(0, 8)}… 1.`,
      '',
    ].join('\n')
  )
})

test('B-R2: while Marigold is active, the addresses of Zebediah’s request answer 404, a tab left open on it reads itself again, and its forms change nothing', async () => {
  if (!his.sent || !his.draftUrl) throw new Error('B-R1 did not run')
  await expect(activePerson(page)).toHaveText(ZEB)

  // Two tabs on his requests: one left to notice the switch by itself, one held as it is.
  const noticing = await context.newPage()
  await noticing.goto(his.draftUrl)
  await expect(noticing.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  const held = await context.newPage()
  await held.goto(his.draftUrl)
  await expect(held.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  const heldSent = await context.newPage()
  await heldSent.goto(his.sent.url)
  await expect(heldSent.getByRole('button', { name: 'Record it' })).toBeEnabled()
  await holdAsItIs(held)
  await holdAsItIs(heldSent)
  const hisPagesMark = await currentMark()

  await page.goto('/requests')
  await switchPerson(page, MARI)

  // The tab that was left alone notices, reads itself again, and gets "not found".
  await expect(noticing.getByRole('heading', { name: '404' })).toBeVisible()
  await expect(letterBox(noticing)).toHaveCount(0)
  await expect(noticing.getByRole('main')).not.toContainText(PERSONA.email)
  await noticing.screenshot({ path: m3cEvidence('B-R2a-open-tab-reads-again-404.png'), fullPage: true })
  await noticing.close()

  // Addressed directly: 404, for the request, its complaint and its regulator page, sent or draft.
  const statuses: string[] = []
  for (const url of [his.draftUrl, his.sent.url, `${his.sent.url}/complaint`, `${his.sent.url}/regulator`]) {
    const response = await page.goto(url)
    expect(response?.status(), url).toBe(404)
    // The header still lists both first names; the page itself says nothing of him.
    const text = await page.getByRole('main').innerText()
    for (const secret of HIS_SECRETS.filter((secret) => secret !== PERSONA.lastName)) expect(text, secret).not.toContain(secret)
    statuses.push(`${new URL(url).pathname.replace(/[0-9a-f-]{36}/, '<his request>')} → ${response?.status()}`)
  }
  await page.screenshot({ path: m3cEvidence('B-R2b-his-request-404-for-marigold.png'), fullPage: true })
  // Her own still opens.
  expect((await page.goto(hers.sent!.url))?.status()).toBe(200)

  // The tab held as it was still shows his draft. Everything it can send is refused, and nothing is written:
  // the page was rendered for him, and the session works on her.
  const [zebId, mariId] = profileIds()
  const before = rowsOf(zebId)
  const hersBefore = rowsOf(mariId)
  await letterBox(held).fill('Marigold is active: this must not be saved.')
  const saving = nextAction(held)
  await held.getByRole('button', { name: 'Save changes' }).click()
  const hisSave = await saving
  await expect(held.getByRole('alert').filter({ hasText: OTHER_PERSON })).toBeVisible()
  await expect(held.getByTestId('person-changed')).toBeVisible()
  await held.getByLabel('Date sent').fill(iso(day(0)))
  const sending = nextAction(held)
  await held.getByRole('button', { name: 'I’ve sent it' }).click()
  const hisSend = await sending
  await expect(held.getByRole('alert').filter({ hasText: OTHER_PERSON })).toHaveCount(2)
  await held.screenshot({ path: m3cEvidence('B-R2c-held-tab-save-and-send-refused.png'), fullPage: true })
  held.once('dialog', (dialog) => void dialog.accept())
  await held.getByRole('button', { name: 'Discard draft' }).click()
  const confirmDiscard = held.getByRole('button', { name: 'Yes, discard it' })
  const discarding = nextAction(held)
  if (await confirmDiscard.isVisible().catch(() => false)) await confirmDiscard.click()
  const hisDiscard = await discarding
  await expect(held.getByRole('alert').filter({ hasText: OTHER_PERSON })).toHaveCount(3)

  // And on his sent request: a reply is refused.
  const form = heldSent.locator('form').filter({ has: heldSent.getByText('Record what happened', { exact: true }) })
  await form.getByRole('radio', { name: /^They say it is done/ }).check()
  await form.getByLabel('Date it happened').fill(iso(day(0)))
  const replying = nextAction(heldSent)
  await form.getByRole('button', { name: 'Record it' }).click()
  const hisReply = await replying
  await expect(form.getByRole('alert').filter({ hasText: OTHER_PERSON })).toBeVisible()
  await heldSent.screenshot({ path: m3cEvidence('B-R2d-held-tab-reply-refused.png'), fullPage: true })

  expect(rowsOf(zebId)).toBe(before)
  expect(rowsOf(mariId)).toBe(hersBefore)

  // The same four requests, sent as a page rendered for Marigold would send them (her session's mark,
  // his request's ID): each is answered like a request that does not exist, and nothing is written.
  const asHers = {
    save: await sendAsCurrentPage(page, hisSave, hisPagesMark),
    send: await sendAsCurrentPage(page, hisSend, hisPagesMark),
    discard: await sendAsCurrentPage(page, hisDiscard, hisPagesMark),
    reply: await sendAsCurrentPage(page, hisReply, hisPagesMark),
  }
  expect(asHers.save).toContain('This request can no longer be changed.')
  expect(asHers.send).toContain('That request no longer exists.')
  expect(asHers.discard).toContain('Only a draft can be discarded, and this is not one (or it is already gone).')
  expect(asHers.reply).toContain('That request no longer exists.')
  for (const answer of Object.values(asHers)) expect(answer).not.toContain(OTHER_PERSON)
  expect(rowsOf(zebId)).toBe(before)
  expect(rowsOf(mariId)).toBe(hersBefore)
  await held.close()
  await heldSent.close()

  writeFileSync(
    m3cEvidence('B-R2-other-persons-request.log'),
    [
      `Active person: ${MARI}. ${ZEB}’s draft ${his.draftRef} and his sent request ${his.sent.ref}:`,
      ...statuses.map((line) => `  GET ${line}`),
      'A tab that was open on his draft when the switch was made in another tab read itself again within the test’s wait and showed 404; his letter was no longer on the screen.',
      'A tab held from noticing the switch (its status checks answered as before) still showed his draft. From it,',
      `"Save changes", "I’ve sent it" and "Discard draft" were each answered: "${OTHER_PERSON}" with a button to reload.`,
      'From a tab held on his sent request, "They say it is done" was answered the same.',
      'The same four requests sent again as a page of hers would send them (the session’s current person mark, his request’s ID):',
      '  save → "This request can no longer be changed."',
      '  sent → "That request no longer exists."',
      '  discard → "Only a draft can be discarded, and this is not one (or it is already gone)."',
      '  reply → "That request no longer exists."',
      'His and her profile, identifiers, requests, events and one-off record were byte-identical before and after all eight.',
      '',
    ].join('\n')
  )
})

test('B-R2: Back after a switch does not bring the other person’s request back', async () => {
  if (!his.draftUrl || !his.draftRef || !hers.sent) throw new Error('B-R1 did not run')
  // As Zebediah, his draft opened by links inside the page: the tab holds it as a page it has shown.
  await page.goto('/requests')
  await switchPerson(page, ZEB)
  await page.locator(`[data-testid="request-row"][data-ref="${his.draftRef}"]`).getByRole('link').click()
  await expect(page).toHaveURL(his.draftUrl)
  await expect(letterBox(page)).toHaveValue(new RegExp(PERSONA.email.replaceAll('.', '\\.')))

  // Switched from his request's page: the list for her, at an address that names nothing.
  await switchPerson(page, MARI)
  await expect(page).toHaveURL(/\/requests$/)
  expect(await refsShown()).toEqual([hers.sent.ref])

  // Back leads to his request's address, which is not hers: not found, and no letter.
  await page.goBack()
  await expect(page).toHaveURL(his.draftUrl)
  await expect(page.getByRole('heading', { name: '404' })).toBeVisible()
  await expect(letterBox(page)).toHaveCount(0)
  await expect(page.getByRole('main')).not.toContainText(PERSONA.email)
  await expect(activePerson(page)).toHaveText(MARI)
  await page.screenshot({ path: m3cEvidence('B-R2e-back-after-switch-404.png'), fullPage: true })

  await page.goForward()
  await expect(page).toHaveURL(/\/requests$/)
  expect(await refsShown()).toEqual([hers.sent.ref])
})

test('B-R3: “Everyone” counts both people’s requests and names the person on each row; following a row switches person', async () => {
  if (!his.sent || !his.draftRef || !hers.sent) throw new Error('B-R1 did not run')
  await page.goto('/dashboard')
  await expect(activePerson(page)).toHaveText(MARI)
  await expect(count('drafts')).toHaveText('0')
  await expect(count('needs-you')).toHaveText('1')

  await page.getByTestId('dashboard-tabs').getByRole('link', { name: 'Everyone' }).click()
  await expect(page).toHaveURL(/\/dashboard\/everyone$/)
  await expect(page.getByTestId('everyone-note')).toContainText('The requests of all 2 people in this vault.')
  // His draft and his overdue request, and her overdue request.
  await expect(count('drafts')).toHaveText('1')
  await expect(count('waiting')).toHaveText('0')
  await expect(count('needs-you')).toHaveText('2')
  await expect(count('finished')).toHaveText('0')
  expect(await refsShown()).toEqual([his.sent.ref, his.draftRef, hers.sent.ref].sort())

  const attention = (ref: string) => page.locator(`[data-testid="attention-row"][data-ref="${ref}"]`)
  await expect(attention(his.sent.ref).getByTestId('attention-person')).toHaveText(ZEB)
  await expect(attention(his.draftRef).getByTestId('attention-person')).toHaveText(ZEB)
  await expect(attention(hers.sent.ref).getByTestId('attention-person')).toHaveText(MARI)
  const row = (ref: string) => page.locator(`[data-testid="request-row"][data-ref="${ref}"]`)
  await expect(row(his.sent.ref).getByTestId('request-person')).toHaveText(ZEB)
  await expect(row(hers.sent.ref).getByTestId('request-person')).toHaveText(MARI)
  // First names and nothing else of a person.
  const text = await page.getByRole('main').innerText()
  for (const secret of [...HIS_SECRETS, ...HER_SECRETS].filter((secret) => secret !== ZEB && secret !== MARI)) {
    expect(text, secret).not.toContain(secret)
  }
  await page.screenshot({ path: m3cEvidence('B-R3a-everyone.png'), fullPage: true })

  // Following his row, while she is active, switches to him and opens his request.
  await attention(his.sent.ref).getByRole('button', { name: /^Prepare a complaint/ }).click()
  await expect(page).toHaveURL(his.sent.url)
  await expect(page.getByTestId('request-ref')).toHaveText(his.sent.ref)
  await expect(activePerson(page)).toHaveText(ZEB)
  await expect(page.getByTestId('disclosed-details')).toContainText(HIS_ADDRESS)
  await page.screenshot({ path: m3cEvidence('B-R3b-followed-row-switched-to-zebediah.png'), fullPage: true })

  // And from the table, back to hers.
  await page.goto('/dashboard/everyone')
  await row(hers.sent.ref).getByRole('button', { name: new RegExp(`^${EQUIFAX}`) }).click()
  await expect(page).toHaveURL(hers.sent.url)
  await expect(activePerson(page)).toHaveText(MARI)
  await expect(page.getByTestId('disclosed-details')).toContainText(HER_ADDRESS)

  writeFileSync(
    m3cEvidence('B-R3-everyone.log'),
    [
      `Marigold’s own dashboard: 0 drafts, 1 needing her (${hers.sent.ref}).`,
      `"Everyone": 1 draft, 0 waiting, 2 needing someone, 0 finished; rows ${his.sent.ref} (Zebediah), ${his.draftRef} (Zebediah), ${hers.sent.ref} (Marigold).`,
      'Each attention row and each row of the table names its person by first name. The page showed no last name, email, phone number or street of either person.',
      `With Marigold active, "Prepare a complaint" on ${his.sent.ref} opened that request with the header showing Zebediah; from "Everyone" again, the table’s row for ${hers.sent.ref} opened it with the header showing Marigold.`,
      'The addresses were /dashboard/everyone and /requests/<request id>: none names a person.',
      '',
    ].join('\n')
  )
})

test('B-R5: with requests, replies and a complaint for both people, nothing of either is in the file, the log, an address, a cookie or the browser’s storage', async () => {
  if (!his.sent || !hers.sent) throw new Error('B-R1 did not run')

  // Each of them: a reply with a note, then a complaint that answers it, sent.
  for (const [who, request, note] of [
    [MARI, hers.sent, HER_NOTE],
    [ZEB, his.sent, HIS_NOTE],
  ] as const) {
    await page.goto('/requests')
    await switchPerson(page, who)
    await page.goto(request.url)
    await expect(page.getByTestId('request-ref')).toHaveText(request.ref)
    await recordReply(page, 'They acknowledged it', { daysAgo: 35, note })
    await prepareComplaint(page, EQUIFAX, `They only acknowledged it. ${note}`)
    await sendComplaint(page, 1)
    await expect(page.getByTestId('request-ref')).toHaveText(request.ref)
  }
  await page.goto('/dashboard/everyone')
  await expect(page.getByTestId('request-complaint')).toHaveCount(2)
  await page.goto('/profile')
  await page.goto('/other-actions')

  const ids = profileIds()
  expect(ids).toHaveLength(2)
  const secrets = [...HIS_SECRETS, ...HER_SECRETS, 'only acknowledged', HIS_NOTE, HER_NOTE]

  // The database file and anything beside it.
  const files = readdirSync(app.dataDir)
  for (const bytes of dataFiles()) {
    for (const secret of secrets) expect(holdsText(bytes, secret), `file: ${secret}`).toBe(false)
  }
  // What can be read in it of a person: an ID, a place, and how many rows.
  expect(query('SELECT jurisdiction FROM profiles ORDER BY created_at, rowid')).toEqual([
    { jurisdiction: 'AU-QLD' },
    { jurisdiction: 'AU-NSW' },
  ])

  // The server's log.
  const log = readFileSync(app.logPath)
  for (const secret of [...secrets, ...ids]) expect(holdsText(log, secret), `log: ${secret}`).toBe(false)

  // Every address the browser asked for, in this test and the three before it.
  expect(asked.length).toBeGreaterThan(200)
  for (const url of asked) {
    const plain = decodeURIComponent(url)
    for (const secret of [...secrets, ...ids]) expect(plain.includes(secret), `address: ${secret} in ${url}`).toBe(false)
  }

  // Cookies: the session token and nothing else, and it names nobody.
  const cookies = await context.cookies()
  expect(cookies.map((cookie) => cookie.name)).toEqual(['rm_session'])
  for (const secret of [...secrets, ...ids]) expect(cookies[0].value).not.toContain(secret)

  // The browser's storage, on pages of both people.
  const storage: string[] = []
  for (const who of [ZEB, MARI]) {
    await page.goto('/dashboard')
    await switchPerson(page, who)
    for (const path of ['/dashboard', '/dashboard/everyone', '/requests', '/profile', '/settings']) {
      await page.goto(path)
      const kept = await page.evaluate(async () => ({
        local: localStorage.length,
        session: sessionStorage.length,
        databases: (await indexedDB.databases()).length,
        caches: (await caches.keys()).length,
      }))
      expect(kept, `${who} ${path}`).toEqual({ local: 0, session: 0, databases: 0, caches: 0 })
      storage.push(`${who} ${path}`)
    }
  }
  // The status answer a page polls carries a mark of the choice, not the person.
  const status = await (await page.request.get('/vault/status')).text()
  for (const secret of [...secrets, ...ids]) expect(status).not.toContain(secret)

  writeFileSync(
    m3cEvidence('B-R5-scan.log'),
    [
      `Both people have a request to ${EQUIFAX} with an acknowledgement (with a note naming a street) and a complaint recorded as sent.`,
      `Looked for ${secrets.length} strings: each person’s first name, the last name, the former name, both people’s email addresses, phone numbers (E.164, digits, spaced), streets and suburbs, and the words of their notes and reasons.`,
      `Data directory (${JSON.stringify(files)}), as UTF-8 and UTF-16: none found.`,
      `Server log (${log.length} bytes): none found, and neither profile ID.`,
      `${asked.length} addresses the browser asked the app for: none holds any of them, nor a profile ID.`,
      `Cookies: ${JSON.stringify(cookies.map((cookie) => cookie.name))}; the value holds none of them.`,
      `localStorage, sessionStorage, IndexedDB and Cache Storage were empty on: ${storage.join('; ')}.`,
      `GET /vault/status answered with the keys ${JSON.stringify(Object.keys(JSON.parse(status)).sort())} and no name or ID.`,
      'Readable in the file about a person: the profile row’s ID, its jurisdiction (AU-QLD, AU-NSW) and timestamps, and which rows carry that ID.',
      '',
    ].join('\n')
  )
})

test('B-R4: removing Marigold needs her first name, removes her rows and none of Zebediah’s; the last person cannot be removed', async () => {
  if (!his.sent || !hers.sent) throw new Error('B-R1 did not run')
  const [zebId, mariId] = profileIds()

  // A tab on Zebediah's profile, held as it is now: it will still offer to remove him when he is the last.
  await page.goto('/dashboard')
  await switchPerson(page, ZEB)
  const stale = await context.newPage()
  await stale.goto('/profile')
  await expect(stale.getByRole('button', { name: `Remove ${ZEB}` })).toBeVisible()
  await holdAsItIs(stale)
  const stalePagesMark = await currentMark()

  await switchPerson(page, MARI)
  await page.goto('/profile')
  const remove = page.getByTestId('remove-person')
  await expect(remove.getByRole('heading', { name: 'Remove this person' })).toBeVisible()
  const button = remove.getByRole('button', { name: `Remove ${MARI}` })
  const box = remove.getByLabel(`Type “${MARI}” to confirm`)
  // Since M4 removal also asks for the vault's passphrase; the box is emptied after every answer.
  const passphrase = remove.getByLabel('Passphrase', { exact: true })
  await expect(box).toBeEnabled()
  // Nothing typed: nothing to send.
  await expect(button).toBeDisabled()

  // The other person's name, and her last name: refused by the server, and nothing is removed.
  const everything = () => JSON.stringify([rowsOf(zebId), rowsOf(mariId)])
  const before = everything()
  for (const wrong of [ZEB, SECOND_PERSONA.lastName, `${MARI} ${SECOND_PERSONA.lastName}`]) {
    await box.fill(wrong)
    await passphrase.fill(PASSPHRASE)
    await button.click()
    // Emptied when the answer comes: the message is then this attempt's, not the one before.
    await expect(passphrase).toHaveValue('')
    await expect(page.getByTestId('remove-person-error')).toHaveText(
      'Type their first name to confirm.'
    )
    expect(everything(), wrong).toBe(before)
  }
  await page.screenshot({ path: m3cEvidence('B-R4a-wrong-name-refused.png'), fullPage: true })

  const hisRows = rowsOf(zebId)
  const herRequests = query<{ id: string; ref_token: string }>('SELECT id, ref_token FROM requests WHERE profile_id = ?', mariId)
  expect(herRequests.map((request) => request.ref_token)).toEqual([hers.sent.ref])
  expect(query('SELECT COUNT(*) AS n FROM identifiers WHERE profile_id = ?', mariId)).toEqual([{ n: 3 }])

  // Her first name: she is removed, and the app goes on with Zebediah.
  await box.fill(MARI)
  await passphrase.fill(PASSPHRASE)
  await button.click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(activePerson(page)).toHaveText(ZEB)
  await expect(personList(page)).toHaveCount(0)
  await expect(page.getByTestId('dashboard-tabs')).toHaveCount(0)
  expect(await refsShown()).toEqual([his.sent.ref, his.draftRef!].sort())
  await page.screenshot({ path: m3cEvidence('B-R4b-after-removal-zebediah-alone.png'), fullPage: true })

  // Her rows are gone, every one; his are byte-identical.
  expect(rowsOf(mariId)).toBe('[[],[],[],[],[]]')
  expect(query('SELECT COUNT(*) AS n FROM request_events WHERE request_id = ?', herRequests[0].id)).toEqual([{ n: 0 }])
  expect(profileIds()).toEqual([zebId])
  expect(rowsOf(zebId)).toBe(hisRows)
  // Not left in the file's unused space either.
  for (const bytes of dataFiles()) {
    for (const gone of [mariId, herRequests[0].id, hers.sent.ref]) expect(holdsText(bytes, gone), gone).toBe(false)
  }
  expect((await page.goto(hers.sent.url))?.status()).toBe(404)
  await page.goto('/settings')
  await expect(page.getByTestId('people-row')).toHaveText([`${ZEB} (shown now)`])

  // The last person: his profile page offers no removal,
  await page.goto('/profile')
  await expect(page.getByTestId('remove-person-last')).toHaveText(
    `${ZEB} is the only person in this vault, so they cannot be removed. To remove everything, use “Delete everything” in Settings.`
  )
  await expect(page.getByTestId('remove-person').getByRole('button')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('B-R4c-last-person-no-removal.png'), fullPage: true })

  // and the server refuses the form of a page that still has it: first because that page is from
  // before the session changed person (twice, since), and, sent as his page of now would send it,
  // because he is the last.
  await stale.getByLabel(`Type “${ZEB}” to confirm`).fill(ZEB)
  await stale.getByTestId('remove-person').getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  const removing = nextAction(stale)
  await stale.getByRole('button', { name: `Remove ${ZEB}` }).click()
  const removal = await removing
  await expect(stale.getByTestId('remove-person-error')).toHaveText(OTHER_PERSON)
  await stale.screenshot({ path: m3cEvidence('B-R4d-last-person-refused-by-server.png'), fullPage: true })
  expect(rowsOf(zebId)).toBe(hisRows)
  const asHisPageNow = await sendAsCurrentPage(page, removal, stalePagesMark)
  expect(asHisPageNow).toContain(
    'This is the only person in the vault, so they cannot be removed. To remove everything, use “Delete everything” in Settings.'
  )
  expect(rowsOf(zebId)).toBe(hisRows)
  expect(profileIds()).toEqual([zebId])
  await stale.close()

  writeFileSync(
    m3cEvidence('B-R4-remove-a-person.log'),
    [
      `On Marigold’s Profile page, "Remove this person": with "${ZEB}", "${SECOND_PERSONA.lastName}" and "${MARI} ${SECOND_PERSONA.lastName}" typed the server answered "Type their first name to confirm." and every row of both people was unchanged.`,
      `With "${MARI}" typed: removed. The app showed Zebediah’s dashboard; the header had no list and the dashboard no "Everyone".`,
      `Rows with her profile ID afterwards: profiles 0, identifiers 0 (were 3), requests 0 (was 1: ${hers.sent.ref}), events of that request 0, one-off record 0. Her request’s address answers 404.`,
      'Zebediah’s profile, identifiers, requests, events and one-off record: byte-identical before and after.',
      'Her profile ID, her request’s ID and its reference code are nowhere in the files of the data directory (UTF-8 or UTF-16), unused space included.',
      'Zebediah’s Profile page then says he is the only person and offers no removal. A tab opened on his Profile page while there were two people, and held from noticing the change, still had the form: "Zebediah" typed and sent → "' + OTHER_PERSON + '" The same request sent as his page of now would send it (the session’s current person mark) → "This is the only person in the vault, so they cannot be removed. To remove everything, use “Delete everything” in Settings." His rows were unchanged by both.',
      '',
    ].join('\n')
  )
})

test('B: the browser asked for nothing outside the app', async () => {
  expect(outside).toEqual([])
})
