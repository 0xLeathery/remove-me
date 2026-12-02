/**
 * M2 runtime checklist, the profile: A-R1 (onboarding wizard), A-R2 (profile
 * cards, restart), A-R3 (New Zealand address, E.164) and A-R4 (database scan).
 * One server, one browser context, in order: each step builds on the last.
 *
 * Only the fake persona is typed in.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Dialog,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test'
import {
  HOST,
  PASSPHRASE,
  PERSONA,
  PORT,
  REPO_ROOT,
  evidence,
  m3FixEvidence,
  startApp,
  type AppServer,
} from './support/app'
import { nextStep, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })

const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const HOME = '12 Banksia Street, Paddington QLD 4064, Australia'
const HOME_EDITED = '14 Banksia Street, Paddington QLD 4064, Australia'
const SECOND_FORMER_NAME = 'Zeb Ashgrove'
const NZ = {
  line1: '8 Kauri Road',
  locality: 'Auckland',
  region: 'Tāmaki Makaurau',
  postcode: '1010',
  shown: '8 Kauri Road, Auckland Tāmaki Makaurau 1010, New Zealand',
}
const INVALID_PHONE = 'Enter a valid phone number. For a number outside Australia, start with + and the country code'

let app: AppServer
let context: BrowserContext
let page: Page

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'profile' })
  context = await browser.newContext()
  page = await context.newPage()
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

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

function card(name: string): Locator {
  return page.getByRole('region', { name, exact: true })
}

/** True when `needle` is in `haystack` as UTF-8 or UTF-16 (either byte order). */
function holdsText(haystack: Buffer, needle: string): boolean {
  const utf16le = Buffer.from(needle, 'utf16le')
  const utf16be = Buffer.from(utf16le).swap16()
  return (
    haystack.includes(Buffer.from(needle, 'utf8')) ||
    haystack.includes(utf16le) ||
    haystack.includes(utf16be)
  )
}

test('A-R1: a new vault goes to /onboarding, and every screen that needs a profile leads there', async () => {
  await setUpVault(page)
  await expect(page.getByRole('heading', { name: 'Your details', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your name', exact: true })).toBeVisible()
  await page.screenshot({ path: evidence('A-R1a-new-vault-lands-on-onboarding.png'), fullPage: true })

  for (const path of ['/', '/dashboard', '/brokers', '/requests', '/profile']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/onboarding$/)
  }
  // Settings stays reachable: backup and "Delete everything" need no profile.
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  expect(query('SELECT id FROM profiles')).toHaveLength(0)
})

test('M3 fix round: the wizard\'s first step takes nothing until the page\'s scripts have loaded, so a name typed the instant it appears is not lost', async () => {
  // Hold the page's scripts back, as a slow machine would. The wizard's
  // first step is in the server's HTML, so it is on screen before they run.
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const holdScripts = async (route: Route) => {
    if (route.request().resourceType() === 'script') await held
    await route.continue()
  }
  await page.route('**/_next/static/**', holdScripts)
  try {
    await page.goto('/onboarding', { waitUntil: 'commit' })
    await expect(page.getByRole('heading', { name: 'Your name', exact: true })).toBeVisible()
    const first = page.getByLabel('First name')
    const last = page.getByLabel('Last name')
    const next = page.getByRole('button', { name: 'Next', exact: true })

    // Before the scripts: the boxes and the button are off. Typed into now,
    // a box would hold a value the script never hears of, and the script
    // would write its own empty value back over it.
    await expect(next).toBeDisabled()
    for (const box of [first, page.getByLabel('Middle name'), last]) await expect(box).toBeDisabled()
    await expect(first.fill(PERSONA.firstName, { timeout: 500 })).rejects.toThrow()
    await expect(first).toHaveValue('')
    await page.screenshot({ path: m3FixEvidence('onboarding-a-boxes-off-until-scripts-load.png'), fullPage: true })

    // The scripts arrive. What is typed from here on stays, whatever is typed next.
    release()
    await expect(next).toBeEnabled()
    await first.fill(PERSONA.firstName)
    await last.fill(PERSONA.lastName)
    await expect(first).toHaveValue(PERSONA.firstName)
    await nextStep(page, 'Where you live')
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(first).toHaveValue(PERSONA.firstName)
    await expect(last).toHaveValue(PERSONA.lastName)
    await page.screenshot({ path: m3FixEvidence('onboarding-b-name-kept.png'), fullPage: true })
  } finally {
    release()
    // Lets the requests still held go through before the hold is taken off.
    await page.unrouteAll({ behavior: 'wait' })
  }

  // Leave the wizard, agreeing to lose what was typed, so the next check starts it afresh.
  const agree = (dialog: Dialog) => void dialog.accept()
  page.on('dialog', agree)
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  page.off('dialog', agree)
})

test('A-R1: the wizard takes the persona, rejects a five-digit Australian postcode and an invalid mobile, and saves', async () => {
  await page.goto('/onboarding')

  // Step 1: the name is required; a former name is added.
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Enter your first name')).toBeVisible()
  await expect(page.getByText('Enter your last name')).toBeVisible()
  await page.getByLabel('First name').fill(PERSONA.firstName)
  await page.getByLabel('Last name').fill(PERSONA.lastName)
  await page.getByRole('button', { name: /Add a former name/ }).click()
  await page.getByRole('group', { name: 'Former name 1' }).getByLabel('Full name').fill(PERSONA.formerName)
  await page.screenshot({ path: evidence('A-R1b-step-1-name-and-former-name.png'), fullPage: true })
  await nextStep(page, 'Where you live')

  // Step 2: Australia, and a state or territory must be chosen.
  await expect(page.getByLabel('Country')).toHaveValue('AU')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Choose a state or territory')).toBeVisible()
  await page.getByLabel('State or territory').selectOption({ label: PERSONA.state })
  await nextStep(page, 'Addresses')

  // Step 3: the persona's Australian address; a five-digit postcode is refused.
  await page.getByRole('button', { name: /Add an address/ }).click()
  const address = page.getByRole('group', { name: 'Address 1' })
  await expect(address.getByLabel('Country')).toHaveValue('AU')
  await address.getByLabel('Street address').fill(PERSONA.address.line1)
  await address.getByLabel('Suburb, town or city').fill(PERSONA.address.locality)
  await address.getByLabel('State or territory').selectOption(PERSONA.address.region)
  await address.getByLabel('Postcode').fill('40644')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(address.getByText('An Australian postcode has four digits')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Addresses', exact: true })).toBeVisible()
  await page.screenshot({ path: evidence('A-R1c-five-digit-postcode-rejected.png'), fullPage: true })
  await address.getByLabel('Postcode').fill(PERSONA.address.postcode)
  await nextStep(page, 'Phone numbers')

  // Step 4: the persona's mobile; a number one digit short is refused.
  await page.getByRole('button', { name: /Add a phone number/ }).click()
  const phone = page.getByRole('group', { name: 'Phone 1' })
  await phone.getByLabel('Phone number').fill('0491 570 15')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(phone.getByText(INVALID_PHONE)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Phone numbers', exact: true })).toBeVisible()
  await page.screenshot({ path: evidence('A-R1d-invalid-mobile-rejected.png'), fullPage: true })
  await phone.getByLabel('Phone number').fill(PERSONA.mobile)
  await nextStep(page, 'Email addresses')

  // Step 5: two addresses; the first is the contact mailbox.
  await page.getByRole('group', { name: 'Email 1' }).getByLabel('Email address').fill(PERSONA.email)
  await page.getByRole('button', { name: /Add an email address/ }).click()
  await page.getByRole('group', { name: 'Email 2' }).getByLabel('Email address').fill(PERSONA.oldEmail)
  await expect(page.getByRole('group', { name: 'Email 1' }).getByLabel('Brokers reply to this address')).toBeChecked()
  await expect(page.getByRole('group', { name: 'Email 2' }).getByLabel('Brokers reply to this address')).not.toBeChecked()
  await page.screenshot({ path: evidence('A-R1e-step-5-emails-contact-mailbox.png'), fullPage: true })
  await nextStep(page, 'Review and save')

  // Step 6: everything entered, nothing stored yet.
  const main = page.getByRole('main')
  for (const text of [FULL_NAME, PERSONA.formerName, 'Queensland, Australia', HOME, PERSONA.mobile, PERSONA.email, PERSONA.oldEmail]) {
    await expect(main.getByText(text, { exact: true })).toBeVisible()
  }
  expect(query('SELECT id FROM profiles')).toHaveLength(0)
  expect(query('SELECT id FROM identifiers')).toHaveLength(0)
  await page.screenshot({ path: evidence('A-R1f-review.png'), fullPage: true })

  // Nothing typed has gone into the address bar or the browser's storage.
  expect(page.url()).toMatch(/\/onboarding$/)
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)

  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  await page.screenshot({ path: evidence('A-R1g-saved-dashboard.png'), fullPage: true })

  // One profile with its five identifiers, written together.
  expect(query('SELECT jurisdiction, onboarding_completed FROM profiles')).toEqual([
    { jurisdiction: PERSONA.jurisdiction, onboarding_completed: 1 },
  ])
  expect(query('SELECT kind, is_contact_mailbox, position FROM identifiers ORDER BY kind, position')).toEqual([
    { kind: 'address', is_contact_mailbox: 0, position: 0 },
    { kind: 'email', is_contact_mailbox: 1, position: 0 },
    { kind: 'email', is_contact_mailbox: 0, position: 1 },
    { kind: 'former_name', is_contact_mailbox: 0, position: 0 },
    { kind: 'phone', is_contact_mailbox: 0, position: 0 },
  ])
  expect(new Set(query<{ created_at: string }>('SELECT created_at FROM identifiers').map((row) => row.created_at)).size).toBe(1)

  // The wizard is done with: it now leads to the profile.
  await page.goto('/onboarding')
  await expect(page).toHaveURL(/\/profile$/)

  writeFileSync(
    evidence('A-R1-onboarding.log'),
    [
      'New vault: /, /dashboard, /brokers, /requests and /profile all redirect to /onboarding; /settings stays reachable.',
      'Step 1 with empty names: "Enter your first name", "Enter your last name".',
      'Step 2 with no state: "Choose a state or territory".',
      'Step 3 with postcode 40644: "An Australian postcode has four digits"; accepted with 4064.',
      `Step 4 with 0491 570 15: "${INVALID_PHONE}"; accepted with 0491 570 156.`,
      'Review showed every entry; the database held no profile and no identifier until "Save profile".',
      `After saving: profiles ${JSON.stringify(query('SELECT jurisdiction, onboarding_completed FROM profiles'))}`,
      `identifiers ${JSON.stringify(query('SELECT kind, is_contact_mailbox, position FROM identifiers ORDER BY kind, position'))}`,
      '',
    ].join('\n')
  )
})

test('A-R1: the wizard warns before the page is left with unsaved entries', async ({ browser }) => {
  // This spec's vault has its profile by now, so its wizard is closed. The
  // check needs a vault without one: a second server on the next port.
  const other = await startSecondApp(browser)
  try {
    const wizard = other.page
    await wizard.getByLabel('First name').fill(PERSONA.firstName)

    // A link inside the app: asked first, and staying keeps what was typed.
    let asked = ''
    wizard.once('dialog', (dialog) => {
      asked = dialog.message()
      void dialog.dismiss()
    })
    await wizard.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click()
    await expect.poll(() => asked).toBe('You have entries that are not saved. Leave this page and lose them?')
    await expect(wizard).toHaveURL(/\/onboarding$/)
    await expect(wizard.getByLabel('First name')).toHaveValue(PERSONA.firstName)

    // A reload: the browser's own prompt. Staying keeps what was typed.
    let kind = ''
    wizard.once('dialog', (dialog) => {
      kind = dialog.type()
      void dialog.dismiss()
    })
    await wizard.reload({ waitUntil: 'commit', timeout: 3000 }).catch(() => {})
    await expect.poll(() => kind).toBe('beforeunload')
    await expect(wizard.getByLabel('First name')).toHaveValue(PERSONA.firstName)
    await wizard.screenshot({ path: evidence('A-R1h-unsaved-entries-kept-after-declining-to-leave.png'), fullPage: true })

    // Agreeing to leave goes, and the entries are gone on return.
    wizard.once('dialog', (dialog) => void dialog.accept())
    await wizard.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click()
    await expect(wizard).toHaveURL(/\/settings$/)
    await wizard.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' }).click()
    await expect(wizard).toHaveURL(/\/onboarding$/)
    await expect(wizard.getByLabel('First name')).toHaveValue('')

    writeFileSync(
      evidence('A-R1-unsaved-warning.log'),
      [
        `Link to Settings with a first name typed: asked "${asked}"; declined: still on /onboarding with the name in the box.`,
        `Reload with a first name typed: browser dialog of type "${kind}"; declined: the name is still in the box.`,
        'Link to Settings, accepted: /settings. Back to the wizard: the box is empty.',
        '',
      ].join('\n')
    )
  } finally {
    await other.close()
  }
})

/**
 * Starts a second server with its own empty data directory, creates a vault
 * in it and returns a page standing on the first step of its wizard.
 */
async function startSecondApp(browser: Browser) {
  const dir = mkdtempSync(join(tmpdir(), 'remove-me-e2e-wizard-'))
  const port = PORT + 2
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const name of Object.keys(env)) if (name.startsWith('REMOVE_ME_')) delete env[name]
  const child = spawn(process.execPath, [join(REPO_ROOT, 'scripts', 'start.mjs'), '--hostname', HOST, '--port', String(port)], {
    cwd: REPO_ROOT,
    env: { ...env, REMOVE_ME_DATA_DIR: dir, NODE_ENV: 'production' },
    stdio: 'ignore',
  })
  const base = `http://${HOST}:${port}`
  const deadline = Date.now() + 30_000
  for (;;) {
    try {
      if ((await fetch(`${base}/healthz`)).ok) break
    } catch {}
    if (Date.now() > deadline) throw new Error('The second server did not start')
    await new Promise((r) => setTimeout(r, 150))
  }
  const otherContext = await browser.newContext({ baseURL: base })
  const otherPage = await otherContext.newPage()
  await setUpVault(otherPage)
  return {
    page: otherPage,
    async close() {
      await otherContext.close()
      await new Promise<void>((done) => {
        child.once('exit', () => done())
        child.kill('SIGTERM')
      })
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test('A-R2: /profile shows every section with what the wizard saved', async () => {
  await page.goto('/profile')
  await expect(page.getByRole('heading', { name: 'Profile', level: 1 })).toBeVisible()

  await expect(card('Name').getByTestId('profile-name')).toHaveText(FULL_NAME)
  await expect(card('Former names')).toContainText(PERSONA.formerName)
  await expect(card('Where you live')).toContainText('Queensland, Australia')
  await expect(card('Addresses')).toContainText('Home')
  await expect(card('Addresses')).toContainText(HOME)
  await expect(card('Email addresses')).toContainText(PERSONA.email)
  await expect(card('Email addresses')).toContainText(PERSONA.oldEmail)
  await expect(card('Email addresses').getByRole('listitem').filter({ hasText: 'Brokers reply to this address' })).toContainText(PERSONA.email)
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
    'Name',
    'Former names',
    'Where you live',
    'Addresses',
    'Phone numbers',
    'Email addresses',
    // Since M3c: the foot of the page. For the only person in a vault it offers nothing to press.
    'Remove this person',
  ])
  await expect(page.getByTestId('remove-person-last')).toContainText('is the only person in this vault')
  await page.screenshot({ path: evidence('A-R2a-profile-every-section.png'), fullPage: true })
})

test('A-R3: the mobile typed as 0491 570 156 is stored as +61491570156', async () => {
  await page.goto('/profile')
  // The page prints the stored number spaced for reading. Only a number
  // stored with its country code can be shown this way.
  const shown = (await card('Phone numbers').getByRole('listitem').innerText()).trim()
  expect(shown).toBe('+61 491 570 156')
  expect(shown.replaceAll(' ', '')).toBe(PERSONA.mobileE164)

  // Edited again as a local number, and as a different valid one, it is normalised the same way.
  await card('Phone numbers').getByRole('button', { name: 'Edit phone numbers' }).click()
  await expect(card('Phone numbers').getByLabel('Phone number')).toHaveValue('+61 491 570 156')
  await card('Phone numbers').getByLabel('Phone number').fill('0491570156')
  await card('Phone numbers').getByRole('button', { name: 'Save phone numbers' }).click()
  await expect(card('Phone numbers').getByRole('listitem')).toHaveText('+61 491 570 156')
  await page.screenshot({ path: evidence('A-R3a-mobile-stored-in-e164.png'), fullPage: true })

  // An invalid number is refused by the card as it is by the wizard.
  await card('Phone numbers').getByRole('button', { name: 'Edit phone numbers' }).click()
  await card('Phone numbers').getByLabel('Phone number').fill('0491 570 15')
  await card('Phone numbers').getByRole('button', { name: 'Save phone numbers' }).click()
  await expect(card('Phone numbers').getByText(INVALID_PHONE)).toBeVisible()
  await card('Phone numbers').getByRole('button', { name: 'Cancel' }).click()
  await expect(card('Phone numbers').getByRole('listitem')).toHaveText('+61 491 570 156')
})

test('A-R3: a New Zealand address with a free-text region saves', async () => {
  await page.goto('/profile')
  const addresses = card('Addresses')
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  await addresses.getByRole('button', { name: /Add an address/ }).click()

  const second = addresses.getByRole('group', { name: 'Address 2' })
  await second.getByLabel('Type').selectOption('previous')
  await second.getByLabel('Country').selectOption({ label: 'New Zealand' })
  // Outside Australia the region is a text box and, like the postcode, optional.
  await expect(second.getByLabel('State, province or region (optional)')).toHaveJSProperty('tagName', 'INPUT')
  await second.getByLabel('Street address').fill(NZ.line1)
  await second.getByLabel('Suburb, town or city').fill(NZ.locality)
  await second.getByLabel('State, province or region (optional)').fill(NZ.region)
  await second.getByLabel('Postcode (optional)').fill(NZ.postcode)
  await page.screenshot({ path: evidence('A-R3b-new-zealand-address-form.png'), fullPage: true })
  await addresses.getByRole('button', { name: 'Save addresses' }).click()

  await expect(addresses.getByRole('listitem')).toHaveCount(2)
  await expect(addresses.getByRole('listitem').nth(1)).toContainText('Previous')
  await expect(addresses.getByRole('listitem').nth(1)).toContainText(NZ.shown)
  await page.reload()
  await expect(card('Addresses').getByRole('listitem').nth(1)).toContainText(NZ.shown)
  await page.screenshot({ path: evidence('A-R3c-new-zealand-address-saved.png'), fullPage: true })

  expect(query("SELECT kind, position FROM identifiers WHERE kind = 'address' ORDER BY position")).toEqual([
    { kind: 'address', position: 0 },
    { kind: 'address', position: 1 },
  ])
  writeFileSync(
    evidence('A-R3-nz-address-and-e164.log'),
    [
      `Mobile typed in the wizard as "${PERSONA.mobile}"; the profile page prints the stored number as "+61 491 570 156" (= ${PERSONA.mobileE164}).`,
      `Address 2: country New Zealand, region typed as free text "${NZ.region}", postcode "${NZ.postcode}".`,
      `Shown after save and after reload: "${NZ.shown}".`,
      'Unit tests read the stored value itself: src/app/(app)/onboarding/__tests__/actions.test.ts ("with the mobile in E.164").',
      '',
    ].join('\n')
  )
})

test('A-R2: an edited address and an added former name survive a restart and unlock', async () => {
  await page.goto('/profile')
  const before = query<{ id: string }>("SELECT id FROM identifiers WHERE kind = 'address' ORDER BY position")

  // Edit the first address in place; a five-digit postcode is refused here too.
  const addresses = card('Addresses')
  await addresses.getByRole('button', { name: 'Edit addresses' }).click()
  const first = addresses.getByRole('group', { name: 'Address 1' })
  await expect(first.getByLabel('Street address')).toHaveValue(PERSONA.address.line1)
  await first.getByLabel('Street address').fill('14 Banksia Street')
  await first.getByLabel('Postcode').fill('40644')
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  await expect(first.getByText('An Australian postcode has four digits')).toBeVisible()
  await first.getByLabel('Postcode').fill(PERSONA.address.postcode)
  await addresses.getByRole('button', { name: 'Save addresses' }).click()
  await expect(addresses.getByRole('listitem').first()).toContainText(HOME_EDITED)
  // Edited in place: the rows keep their IDs.
  expect(query("SELECT id FROM identifiers WHERE kind = 'address' ORDER BY position")).toEqual(before)

  // Add a second former name.
  const names = card('Former names')
  await names.getByRole('button', { name: 'Edit former names' }).click()
  await names.getByRole('button', { name: /Add a former name/ }).click()
  await names.getByRole('group', { name: 'Former name 2' }).getByLabel('Full name').fill(SECOND_FORMER_NAME)
  await names.getByRole('button', { name: 'Save former names' }).click()
  await expect(names.getByRole('listitem')).toHaveText([PERSONA.formerName, SECOND_FORMER_NAME])
  await page.screenshot({ path: evidence('A-R2b-address-edited-former-name-added.png'), fullPage: true })

  const rowsBefore = query('SELECT * FROM identifiers ORDER BY kind, position')
  await app.restart()

  await page.goto('/profile')
  await expect(page).toHaveURL(/\/unlock$/)
  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)

  await page.goto('/profile')
  await expect(card('Name').getByTestId('profile-name')).toHaveText(FULL_NAME)
  await expect(card('Addresses').getByRole('listitem').first()).toContainText(HOME_EDITED)
  await expect(card('Addresses').getByRole('listitem').nth(1)).toContainText(NZ.shown)
  await expect(card('Former names').getByRole('listitem')).toHaveText([PERSONA.formerName, SECOND_FORMER_NAME])
  await expect(card('Phone numbers').getByRole('listitem')).toHaveText('+61 491 570 156')
  await expect(card('Email addresses')).toContainText(PERSONA.oldEmail)
  expect(query('SELECT * FROM identifiers ORDER BY kind, position')).toEqual(rowsBefore)
  await page.screenshot({ path: evidence('A-R2c-intact-after-restart-and-unlock.png'), fullPage: true })

  writeFileSync(
    evidence('A-R2-profile-edit-and-restart.log'),
    [
      'Sections shown on /profile: Name, Former names, Where you live, Addresses, Phone numbers, Email addresses.',
      `Address 1 edited to "${HOME_EDITED}" (a five-digit postcode was refused first); its row kept its ID.`,
      `Former name added: "${SECOND_FORMER_NAME}".`,
      'Server stopped and started again; /profile redirected to /unlock; unlocked with the passphrase.',
      `After unlock /profile shows the edited address, the New Zealand address and both former names; the ${rowsBefore.length} identifier rows are byte-identical to before the restart.`,
      '',
    ].join('\n')
  )
})

test('A-R2: the name, the place and the contact mailbox can be changed from their cards', async () => {
  await page.goto('/profile')

  await card('Name').getByRole('button', { name: 'Edit name' }).click()
  await card('Name').getByLabel('Middle name').fill('Orlando')
  await card('Name').getByRole('button', { name: 'Save name' }).click()
  await expect(card('Name').getByTestId('profile-name')).toHaveText('Zebediah Orlando Quartermaine')

  await card('Where you live').getByRole('button', { name: 'Edit where you live' }).click()
  await card('Where you live').getByLabel('State or territory').selectOption({ label: 'New South Wales' })
  await card('Where you live').getByRole('button', { name: 'Save where you live' }).click()
  await expect(card('Where you live').getByTestId('profile-place')).toHaveText('New South Wales, Australia')
  expect(query('SELECT jurisdiction FROM profiles')).toEqual([{ jurisdiction: 'AU-NSW' }])

  const emails = card('Email addresses')
  await emails.getByRole('button', { name: 'Edit email addresses' }).click()
  await emails.getByRole('group', { name: 'Email 2' }).getByLabel('Brokers reply to this address').check()
  await emails.getByRole('button', { name: 'Save email addresses' }).click()
  await expect(emails.getByRole('listitem').filter({ hasText: 'Brokers reply to this address' })).toContainText(PERSONA.oldEmail)
  expect(query("SELECT is_contact_mailbox, position FROM identifiers WHERE kind = 'email' ORDER BY position")).toEqual([
    { is_contact_mailbox: 0, position: 0 },
    { is_contact_mailbox: 1, position: 1 },
  ])

  // Put things back as the persona has them, for the scan below.
  await card('Name').getByRole('button', { name: 'Edit name' }).click()
  await card('Name').getByLabel('Middle name').fill('')
  await card('Name').getByRole('button', { name: 'Save name' }).click()
  await expect(card('Name').getByTestId('profile-name')).toHaveText(FULL_NAME)
  await card('Where you live').getByRole('button', { name: 'Edit where you live' }).click()
  await card('Where you live').getByLabel('State or territory').selectOption({ label: PERSONA.state })
  await card('Where you live').getByRole('button', { name: 'Save where you live' }).click()
  await expect(card('Where you live').getByTestId('profile-place')).toHaveText('Queensland, Australia')
  await emails.getByRole('button', { name: 'Edit email addresses' }).click()
  await emails.getByRole('group', { name: 'Email 1' }).getByLabel('Brokers reply to this address').check()
  await emails.getByRole('button', { name: 'Save email addresses' }).click()
  await expect(emails.getByRole('listitem').filter({ hasText: 'Brokers reply to this address' })).toContainText(PERSONA.email)
  await page.screenshot({ path: evidence('A-R2d-cards-edited-and-restored.png'), fullPage: true })
})

test('A-R4: the database file holds none of the persona\'s names, emails, phone digits or street', async () => {
  const secrets = [
    PERSONA.firstName,
    PERSONA.lastName,
    'Ashgrove',
    'Orlando',
    PERSONA.email,
    PERSONA.oldEmail,
    'zeb.quartermaine',
    'zq.old',
    PERSONA.mobileE164,
    '61491570156',
    '491570156',
    '0491570156',
    PERSONA.mobile,
    '491 570 156',
    '570 156',
    'Banksia',
    PERSONA.address.line1,
    '14 Banksia Street',
    PERSONA.address.locality,
    'Kauri',
    'Auckland',
    'Tāmaki',
    'Makaurau',
  ]
  const needles = secrets.flatMap((secret) => [...new Set([secret, secret.toLowerCase(), secret.toUpperCase()])])

  const file = readFileSync(dbFile())
  const found = needles.filter((needle) => holdsText(file, needle))
  expect(found).toEqual([])

  // The plaintext columns hold only what the data model says they may.
  const profileColumns = query<Record<string, unknown>>('SELECT * FROM profiles')
  const identifierColumns = query<Record<string, unknown>>('SELECT * FROM identifiers')
  expect(profileColumns).toHaveLength(1)
  expect(identifierColumns).toHaveLength(7)
  for (const row of [...profileColumns, ...identifierColumns]) {
    expect(String(row.sealed)).toMatch(/^s1\.[A-Za-z0-9+/=_-]+\.[A-Za-z0-9+/=_-]+$/)
  }

  // Nor does the server's log.
  const log = readFileSync(app.logPath, 'utf8')
  expect(needles.filter((needle) => log.includes(needle))).toEqual([])

  writeFileSync(
    evidence('A-R4-database-scan.log'),
    [
      `Scanned ${dbFile().split('/').pop()} (${file.length} bytes) for ${needles.length} spellings of ${secrets.length} persona details, as UTF-8, UTF-16LE and UTF-16BE: none found.`,
      `Details searched: ${secrets.join(' | ')}`,
      `Rows present: profiles ${profileColumns.length}, identifiers ${identifierColumns.length} (2 addresses, 2 emails, 2 former names, 1 phone), every sealed column in the s1.<iv>.<ciphertext> form.`,
      `Server log (${log.length} bytes) scanned for the same spellings: none found.`,
      '',
    ].join('\n')
  )
})
