/**
 * M3c fix round, findings C1 and I1: no write lands on a person other than
 * the one the page showed.
 *
 * - C1: one tab. A profile card is left in edit mode, another is changed
 *   and not saved, and the header switches person. Nothing of the first
 *   person stays on the screen, and the save that card would have sent
 *   (the very request it sent a moment earlier, sent again) is refused and
 *   changes nothing.
 * - I1: two tabs. Tabs left on one person's pages are kept from noticing
 *   the switch made in another tab (their status checks are held). "Save
 *   name", "I've done this", "Prepare request" and "Remove this person"
 *   from those tabs are each answered with "You switched to another
 *   person in this vault…" and change no row of either person; the page
 *   offers to reload, and then shows the person the session works on.
 * - A "switch" to the person already shown changes nothing: another tab
 *   with a card open keeps it, and its save goes through.
 *
 * One server with the registry as shipped. Only the two fake personas are
 * typed in. Nothing here contacts a broker or any other site: the last
 * test fails if the browser asked for anything outside the app.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test'
import { BASE_URL, M3C_FIX_EVIDENCE_DIR, PASSPHRASE, PERSONA, SECOND_PERSONA, m3cFixEvidence, startApp, type AppServer } from './support/app'
import { activePerson, addPerson, completeOnboarding, openPrepareForm, personList, setUpVault, switchPerson } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const ZEB = PERSONA.firstName
const MARI = SECOND_PERSONA.firstName
const HIS_ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'
const HER_ADDRESS = '7 Wattle Lane, Newtown NSW 2042, Australia'
const REFUSED = 'You switched to another person in this vault. This page was for someone else, so nothing was saved.'

let app: AppServer
let context: BrowserContext
let page: Page
/** Every address the browser asked for outside the app. Must stay empty. */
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

/** Everything in the vault's tables, to see that nothing at all was written. */
function everything(): string {
  return JSON.stringify(
    ['profiles', 'identifiers', 'requests', 'request_events', 'settings'].map((table) => query(`SELECT * FROM ${table} ORDER BY 1`))
  )
}

const card = (target: Page, name: string) => target.getByRole('region', { name, exact: true })

/** What every text box, hidden field and text area on the page holds, apart from the person mark itself. */
async function fieldValues(target: Page): Promise<string[]> {
  return target
    .locator('input:not([name="person"]), textarea, select')
    .evaluateAll((fields) => fields.map((field) => (field as HTMLInputElement).value))
}

/**
 * Keeps a tab from noticing that the session has switched person: every
 * status check it makes from now on gets the answer its first one got.
 */
async function holdAsItIs(target: Page): Promise<void> {
  const first = await target.request.get('/vault/status')
  const body = await first.text()
  await target.route('**/vault/status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }))
}

/** The next server-action request the page sends (a POST that names an action). */
function nextAction(target: Page): Promise<Request> {
  return target.waitForRequest((request) => request.method() === 'POST' && 'next-action' in request.headers())
}

/**
 * Sends a recorded server-action request again from the page, exactly as
 * the browser sent it: same action, same body, the session cookie riding
 * along. This is what a form that survived a switch would send.
 */
async function sendAgain(target: Page, recorded: Request): Promise<{ status: number; text: string }> {
  const headers = recorded.headers()
  return target.evaluate(
    async ({ url, action, contentType, body }) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'next-action': action, accept: 'text/x-component', 'content-type': contentType },
        body,
      })
      return { status: response.status, text: await response.text() }
    },
    {
      url: new URL(recorded.url()).pathname,
      action: headers['next-action'],
      contentType: headers['content-type'] ?? 'text/plain;charset=UTF-8',
      body: recorded.postData() ?? '',
    }
  )
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'person-mark', evidenceDir: M3C_FIX_EVIDENCE_DIR })
  context = await browser.newContext({ baseURL: app.baseURL })
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
  await setUpVault(page)
  await completeOnboarding(page, 'full')
  await addPerson(page, SECOND_PERSONA)
  await page.goto('/profile')
  await switchPerson(page, ZEB)
})

test.afterAll(async () => {
  writeFileSync(m3cFixEvidence('C1-I1-person-mark.log'), [...log, ''].join('\n'))
  await context?.close()
  await app?.stop()
})

test('C1: a card left in edit mode does not survive a switch in the same tab, and the save it would have sent is refused', async () => {
  const [zebId, mariId] = profileIds()
  await page.goto('/profile')
  await expect(activePerson(page)).toHaveText(ZEB)

  // A real save of his addresses, through the card: the request it sends is kept, to be sent again later.
  const addresses = card(page, 'Addresses')
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  const saving = nextAction(page)
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  const hisSave = await saving
  await expect(addresses.getByRole('button', { name: 'Edit addresses' })).toBeVisible()
  expect(hisSave.postData()).toContain('12 Banksia Street')

  // The verifier's path: the Addresses card open again, the Name card changed and not saved.
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  await expect(addresses.getByLabel('Street address')).toHaveValue('12 Banksia Street')
  const name = card(page, 'Name')
  await name.getByRole('button', { name: 'Edit name' }).click()
  await name.getByLabel('Last name').fill('Quartermaine-Edited')
  await page.screenshot({ path: m3cFixEvidence('C1a-zebediah-cards-open-before-switch.png'), fullPage: true })

  // The header switches person. The page asks first, because of the unsaved name.
  const asked: string[] = []
  page.once('dialog', (dialog) => {
    asked.push(dialog.message())
    void dialog.accept()
  })
  const hers = rowsOf(mariId)
  const his = rowsOf(zebId)
  await personList(page).selectOption({ label: MARI })
  await expect(activePerson(page)).toHaveText(MARI)
  await expect(page).toHaveURL(/\/profile$/)
  expect(asked).toEqual(['You have entries that are not saved. Switch person and lose them?'])

  // Nothing of his is left on the screen: no card is in edit mode, and no box holds a value of his.
  await expect(page.getByRole('button', { name: /^Save / })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(6)
  await expect(card(page, 'Addresses')).toContainText(HER_ADDRESS)
  const main = await page.getByRole('main').innerText()
  const boxes = await fieldValues(page)
  for (const hisOwn of ['Banksia', 'Paddington', 'Quartermaine-Edited', PERSONA.email, PERSONA.oldEmail, 'Ashgrove', '570 156']) {
    expect(main, hisOwn).not.toContain(hisOwn)
    expect(boxes.join('\n'), hisOwn).not.toContain(hisOwn)
  }
  await page.screenshot({ path: m3cFixEvidence('C1b-marigold-profile-after-switch.png'), fullPage: true })

  // The save the open card would have sent: his address, under the mark of his page. Refused; nothing written.
  const answer = await sendAgain(page, hisSave)
  expect(answer.status).toBe(200)
  expect(answer.text).toContain(REFUSED)
  expect(rowsOf(mariId)).toBe(hers)
  expect(rowsOf(zebId)).toBe(his)
  await page.reload()
  await expect(card(page, 'Addresses')).toContainText(HER_ADDRESS)
  await expect(card(page, 'Addresses')).not.toContainText('Banksia')

  // Her own page saves as it should: a card opened for her, under her page's mark.
  const herName = card(page, 'Name')
  await herName.getByRole('button', { name: 'Edit name' }).click()
  await expect(herName.getByLabel('First name')).toHaveValue(MARI)
  await herName.getByLabel('Middle name').fill('Wren')
  await herName.getByRole('button', { name: 'Save name' }).click()
  await expect(herName).toContainText('Marigold Wren Quartermaine')
  expect(rowsOf(zebId)).toBe(his)

  log.push(
    'C1. One tab, Zebediah’s Profile page: "Edit addresses" open (12 Banksia Street in the box), Name card changed to "Quartermaine-Edited" and not saved.',
    `  Header switched to Marigold. The page asked: ${JSON.stringify(asked[0])} (accepted).`,
    '  After the switch: header "Marigold", address /profile, no card in edit mode (0 "Save …" buttons, 6 "Edit …" buttons),',
    '  her address on the Addresses card, and none of his values in the page text or in any box (Banksia, Paddington, Quartermaine-Edited, his two emails, Ashgrove, 570 156).',
    '  The request the Addresses card had sent for him a moment earlier (his address, his page’s mark), sent again from this tab:',
    `    HTTP ${answer.status}; answer holds ${JSON.stringify(REFUSED)}`,
    '    Marigold’s rows (profile, identifiers, requests, events, one-off record): byte-identical. Zebediah’s: byte-identical.',
    '  Her own Name card, opened and saved afterwards ("Wren" as middle name): saved; his rows still identical.',
    ''
  )
})

test('I1: tabs that have not noticed a switch write nothing: save name, one-off mark, prepare request, remove person', async () => {
  const [zebId, mariId] = profileIds()
  await page.goto('/dashboard')
  await switchPerson(page, ZEB)

  // Three tabs on his pages, each with its form ready, each held from noticing what happens next.
  const profileTab = await context.newPage()
  await profileTab.goto('/profile')
  await card(profileTab, 'Name').getByRole('button', { name: 'Edit name' }).click()
  await card(profileTab, 'Name').getByLabel('Last name').fill('Quartermaine-Stale')
  await expect(profileTab.getByLabel(`Type “${ZEB}” to confirm`)).toBeEnabled()

  const actionsTab = await context.newPage()
  await actionsTab.goto('/other-actions')
  const done = actionsTab.getByRole('button', { name: /^I’ve done this/ }).first()
  await expect(done).toBeEnabled()

  const prepareTab = await context.newPage()
  await openPrepareForm(prepareTab, 'Quantium')
  await prepareTab.getByRole('checkbox', { name: HIS_ADDRESS }).check()

  for (const tab of [profileTab, actionsTab, prepareTab]) await holdAsItIs(tab)

  // The switch, in the first tab.
  await switchPerson(page, MARI)
  const before = everything()
  const hers = rowsOf(mariId)
  const his = rowsOf(zebId)

  // 1. "Save name" from his profile page.
  await card(profileTab, 'Name').getByRole('button', { name: 'Save name' }).click()
  await expect(card(profileTab, 'Name').getByRole('alert')).toHaveText(REFUSED)
  await expect(card(profileTab, 'Name').getByTestId('person-changed')).toBeVisible()
  expect(everything()).toBe(before)
  await profileTab.screenshot({ path: m3cFixEvidence('I1a-stale-tab-save-name-refused.png'), fullPage: true })

  // 2. "Remove this person" from the same page, with his name typed.
  await profileTab.getByLabel(`Type “${ZEB}” to confirm`).fill(ZEB)
  await profileTab.getByTestId('remove-person').getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await profileTab.getByRole('button', { name: `Remove ${ZEB}` }).click()
  await expect(profileTab.getByTestId('remove-person-error')).toHaveText(REFUSED)
  expect(everything()).toBe(before)
  expect(profileIds()).toEqual([zebId, mariId])
  await profileTab.screenshot({ path: m3cFixEvidence('I1b-stale-tab-remove-person-refused.png'), fullPage: true })

  // 3. "I've done this" from his Other actions page.
  await done.click()
  const firstAction = actionsTab.getByTestId('one-off-action').first()
  await expect(firstAction.getByRole('alert')).toHaveText(REFUSED)
  await expect(firstAction.getByTestId('person-changed')).toBeVisible()
  expect(query("SELECT key FROM settings WHERE key LIKE 'one_off_actions:%'")).toEqual([])
  expect(everything()).toBe(before)
  await actionsTab.screenshot({ path: m3cFixEvidence('I1c-stale-tab-one-off-refused.png'), fullPage: true })

  // 4. "Prepare request" from his prepare form, with his address ticked.
  await prepareTab.getByRole('button', { name: 'Prepare request' }).click()
  await expect(prepareTab.getByRole('alert').filter({ hasText: REFUSED })).toBeVisible()
  await expect(prepareTab.getByTestId('person-changed')).toBeVisible()
  await expect(prepareTab).toHaveURL(/\/brokers\/quantium-au\/prepare$/)
  expect(query('SELECT id FROM requests')).toEqual([])
  expect(everything()).toBe(before)
  await prepareTab.screenshot({ path: m3cFixEvidence('I1d-stale-tab-prepare-request-refused.png'), fullPage: true })

  expect(rowsOf(mariId)).toBe(hers)
  expect(rowsOf(zebId)).toBe(his)

  // The way on: the tab is let go, and "Reload this page" shows the person the session works on.
  await profileTab.unroute('**/vault/status')
  await card(profileTab, 'Name').getByTestId('person-changed').click()
  await expect(activePerson(profileTab)).toHaveText(MARI)
  await expect(card(profileTab, 'Name')).toContainText('Marigold Wren Quartermaine')
  await expect(profileTab.getByRole('main')).not.toContainText('Quartermaine-Stale')
  await profileTab.screenshot({ path: m3cFixEvidence('I1e-after-reload-marigold.png'), fullPage: true })

  for (const tab of [profileTab, actionsTab, prepareTab]) await tab.close()
  log.push(
    'I1. Three tabs on Zebediah’s pages, their status checks held so that they do not notice the switch; then the header switched to Marigold in another tab.',
    `  Each answer was ${JSON.stringify(REFUSED)} with a "Reload this page" button; after each, every row of profiles, identifiers, requests, request_events and settings was byte-identical.`,
    '  1. Profile page, Name card, last name "Quartermaine-Stale", "Save name": refused.',
    '  2. Profile page, "Remove this person" with "Zebediah" typed: refused; two profiles as before.',
    '  3. Other actions, "I’ve done this": refused; no one-off record for either person.',
    '  4. Prepare form for Quantium (access to his address ticked), "Prepare request": refused; still on the prepare form; no request exists.',
    '  Once released, "Reload this page" on the first tab showed Marigold’s profile; "Quartermaine-Stale" was gone from the page.',
    ''
  )
})

test('a “switch” to the person the session already works on changes nothing: another tab keeps its open card, and its save goes through', async () => {
  const [zebId] = profileIds()
  const mark = async () => JSON.parse(await (await page.request.get('/vault/status')).text()).person as string

  // A tab left behind on Zebediah's dashboard: it does not notice the switch to Marigold that follows.
  await page.goto('/dashboard')
  await switchPerson(page, ZEB)
  const behind = await context.newPage()
  await behind.goto('/dashboard')
  await expect(activePerson(behind)).toHaveText(ZEB)
  const asItWas = await (await behind.request.get('/vault/status')).text()
  let held = true
  await behind.route('**/vault/status', (route) =>
    held ? route.fulfill({ status: 200, contentType: 'application/json', body: asItWas }) : route.continue()
  )
  await switchPerson(page, MARI)

  // Another tab on Marigold's profile, with a card open and changed. Nothing holds it back.
  const other = await context.newPage()
  await other.goto('/profile')
  const name = card(other, 'Name')
  await name.getByRole('button', { name: 'Edit name' }).click()
  await name.getByLabel('Middle name').fill('Lark')
  const before = await mark()
  const his = rowsOf(zebId)

  // The tab left behind chooses Marigold from its list. The session already works on her.
  held = false
  await personList(behind).selectOption({ label: MARI })
  await expect(activePerson(behind)).toHaveText(MARI)
  expect(await mark()).toBe(before)

  // So no page of hers is out of date: the open card is still there with what was typed, and saves.
  await other.bringToFront()
  await other.waitForTimeout(1500)
  await expect(name.getByLabel('Middle name')).toHaveValue('Lark')
  await name.getByRole('button', { name: 'Save name' }).click()
  await expect(name).toContainText('Marigold Lark Quartermaine')
  expect(rowsOf(zebId)).toBe(his)
  await other.screenshot({ path: m3cFixEvidence('I1f-same-person-switch-keeps-open-card.png'), fullPage: true })

  await other.close()
  await behind.close()
  log.push(
    'Same person chosen again. Session on Marigold; one tab has her Name card open with "Lark" typed; a tab left behind on Zebediah’s dashboard chooses Marigold.',
    '  The mark in GET /vault/status was the same before and after; the open card kept "Lark" and its save went through ("Marigold Lark Quartermaine"); Zebediah’s rows byte-identical.',
    ''
  )
})

test('the browser asked for nothing outside the app', async () => {
  expect(outside).toEqual([])
})
