/**
 * M3c runtime checklist, Part A: A-R7, through the real pages.
 *
 * A registry entry may say which kinds of request each of its channels
 * takes (`kinds`), carry a web form for each kind, and a sentence about a
 * form (`form_note`). No shipped entry does yet: the owner adds that data.
 * These checks use a made-up broker, `Example Forms Co`
 * (`test-fixtures/registry/brokers/example-forms-au.yaml`):
 *
 *   stop marketing   only through its opt-out form (a note, recorded fields)
 *   access           by email or by post, never through a form
 *   correction       by email, or through a second form of its own
 *
 * - The prepare form offers a channel only for the kinds it takes, and the
 *   server refuses any other, whatever the form sends.
 * - The guided page is the form for the request's kind, with its note and
 *   its fields (a middle name, the country, the address in parts).
 * - `registry:check` refuses a `kinds` value the entry does not honour.
 *
 * One server with the made-up brokers beside the registry as shipped (the
 * build itself is never changed). Only the fake persona is typed in.
 * Nothing here contacts any site: the forms' links are read (`href`),
 * never followed, and the last test fails if the browser asked for
 * anything outside the app.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  BASE_URL,
  FIXTURE_FORMS,
  M3C_EVIDENCE_DIR,
  PERSONA,
  REPO_ROOT,
  m3cEvidence,
  startApp,
  type AppServer,
} from './support/app'
import { REQUEST_URL, completeOnboarding, day, iso, openPrepareForm, prepareRequest, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })

const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const ADDRESS_LINE = '12 Banksia Street, Paddington QLD 4064, Australia'
const ONLY_WAY = 'This broker takes this request no other way.'

let app: AppServer
let context: BrowserContext
let page: Page
/** Every address the browser asked for outside the app. Must stay empty. */
const outside: string[] = []

function query<T>(sql: string): T[] {
  const db = new DatabaseSync(join(app.dataDir, 'remove-me.db'), { readOnly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

const kind = (name: RegExp) => page.getByRole('radio', { name })
const byEmail = () => page.getByRole('radio', { name: /^By email/ })
const byPost = () => page.getByRole('radio', { name: /^By post/ })
const byForm = () => page.getByRole('radio', { name: /^Through the broker/ })

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'registry-kinds', evidenceDir: M3C_EVIDENCE_DIR, fixtureBrokers: true })
  context = await browser.newContext()
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  page = await context.newPage()
  await setUpVault(page)
  await completeOnboarding(page, 'full')
})

test.afterAll(async () => {
  await context?.close()
  await app?.stop()
})

test('A-R7: the Brokers page says which kinds each channel of the entry takes', async () => {
  await page.goto('/brokers')
  const entry = page.getByRole('article', { name: FIXTURE_FORMS.name })
  await expect(entry).toBeVisible()
  await expect(entry.getByTestId('channel-kinds')).toHaveText([
    'Only for: stop direct marketing.',
    'Only for: correct your information.',
    'Only for: give access to your information and correct your information.',
    'Only for: give access to your information.',
  ])
  await expect(entry).toContainText(FIXTURE_FORMS.note)
  await entry.screenshot({ path: m3cEvidence('A-R7a-brokers-page-kinds-per-channel.png') })
})

test('A-R7: an entry whose form takes only stop-marketing offers email or post for access and never the form; the server refuses the form for access', async () => {
  await openPrepareForm(page, FIXTURE_FORMS.name)

  // Stop marketing: the opt-out form, and no other way.
  await expect(kind(/^Stop direct marketing/)).toBeChecked()
  await expect(page.getByText(`Through the broker’s own web form. ${ONLY_WAY}`)).toBeVisible()
  for (const radio of [byEmail(), byPost(), byForm()]) await expect(radio).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('A-R7b-stop-marketing-form-only.png'), fullPage: true })

  // Access: email or post. The form is not among the choices, though the entry has two forms.
  await kind(/^Give access/).check()
  await expect(byEmail()).toBeChecked()
  await expect(byPost()).toBeVisible()
  await expect(byForm()).toHaveCount(0)
  await expect(page.getByText(ONLY_WAY)).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('A-R7c-access-email-or-post-never-the-form.png'), fullPage: true })

  // Correction: email, or the entry's second form. Not post.
  await kind(/^Correct your information/).check()
  await expect(byEmail()).toBeChecked()
  await expect(byForm()).toBeVisible()
  await expect(byPost()).toHaveCount(0)

  // What a tampered page would send: access through the form. The server decides by the entry, and refuses.
  await kind(/^Give access/).check()
  await page.locator('form').filter({ has: page.getByRole('button', { name: 'Prepare request' }) }).evaluate((form) => {
    // Whatever the page shows, what is posted names the form as the channel.
    form.addEventListener('formdata', (event) => (event as FormDataEvent).formData.set('channel', 'web_form'))
  })
  await page.getByRole('button', { name: 'Prepare request' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'This request cannot be sent that way to this broker.' })).toBeVisible()
  expect(query('SELECT id FROM requests')).toEqual([])
  await page.screenshot({ path: m3cEvidence('A-R7d-server-refuses-form-for-access.png'), fullPage: true })

  // By post it is a letter to the entry's postal address.
  await page.reload()
  const url = await prepareRequest(page, FIXTURE_FORMS.name, { kind: /^Give access/, channel: /^By post/ })
  await expect(page.getByTestId('postal-address')).toContainText('PO Box 99')
  await expect(page.getByTestId('form-link')).toHaveCount(0)
  expect(query<{ channel: string; kind: string }>('SELECT channel, kind FROM requests')).toEqual([{ channel: 'post', kind: 'access' }])

  writeFileSync(
    m3cEvidence('A-R7-channels-by-kind.log'),
    [
      `${FIXTURE_FORMS.name} (a made-up entry): its opt-out form takes stop_marketing only, a second form takes correction only, its email address takes access and correction, its postal address takes access.`,
      'Prepare form, "Stop direct marketing": "Through the broker\'s own web form. This broker takes this request no other way."; no channel to choose.',
      'Prepare form, "Give access": the choices are "By email, from your own mailbox" and "By post". There is no "Through the broker\'s own web form".',
      'Prepare form, "Correct your information": the choices are email and the web form. There is no "By post".',
      'With "Give access" chosen and the channel sent as web_form (the page changed by hand): "This request cannot be sent that way to this broker."; no request was stored.',
      `Prepared by post instead: a letter to PO Box 99 (${url.replace(/[0-9a-f-]{36}/, '<id>')}).`,
      '',
    ].join('\n')
  )
})

test('A-R7: the guided page is the form for the request\'s kind, shows its note, and puts the details against its fields', async () => {
  // Stop marketing goes one way only, so there is no channel to choose.
  await openPrepareForm(page, FIXTURE_FORMS.name)
  await page.getByRole('checkbox', { name: ADDRESS_LINE }).check()
  await page.getByRole('button', { name: 'Prepare request' }).click()
  await expect(page).toHaveURL(REQUEST_URL)
  const optOutUrl = page.url()

  // The opt-out form's own link (read, never followed), and its note.
  const link = page.getByTestId('form-link')
  await expect(link).toHaveAttribute('href', FIXTURE_FORMS.optOutUrl)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noreferrer noopener')
  await expect(page.getByTestId('form-note')).toHaveText(`About this form: ${FIXTURE_FORMS.note}`)
  await expect(page.getByTestId('no-submit-notice')).toContainText(
    `${FIXTURE_FORMS.name} takes this request only through its own web form.`
  )

  // Its fields, in the form's order, each with what goes into it.
  const field = (label: string) => page.getByTestId('form-field').filter({ hasText: label })
  await expect(field('First name').getByTestId('field-value')).toHaveText(PERSONA.firstName)
  await expect(field('Last name').getByTestId('field-value')).toHaveText(PERSONA.lastName)
  await expect(field('Email').getByTestId('field-value')).toHaveText(PERSONA.email)
  await expect(field('Country of residence').getByTestId('field-value')).toHaveText('Australia')
  await expect(field('Street address').getByTestId('field-value')).toHaveText(PERSONA.address.line1)
  await expect(field('Suburb').getByTestId('field-value')).toHaveText(PERSONA.address.locality)
  await expect(field('State').getByTestId('field-value')).toHaveText(PERSONA.address.region)
  await expect(field('Postcode').getByTestId('field-value')).toHaveText(PERSONA.address.postcode)
  // The persona has no middle name, and the address no second line: each says so.
  await expect(field('Middle name')).toContainText('Your profile has no middle name.')
  await expect(field('Apartment or unit')).toContainText('The address you chose has no second line. Leave it empty.')
  await expect(field('Anything else')).toContainText('Nothing from your profile goes here.')
  // What the request discloses includes the country the form asks for.
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Address:${ADDRESS_LINE}Country:Australia`
  )
  await page.screenshot({ path: m3cEvidence('A-R7e-guided-page-with-form-note-and-fields.png'), fullPage: true })

  // Recorded as submitted: the record is that list.
  await expect(async () => {
    await page.getByLabel('Date submitted').fill(iso(day(-1)), { timeout: 2000 })
    await page.getByRole('button', { name: 'I’ve submitted it' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()
  await page.goto(optOutUrl)
  await expect(page.getByTestId('request-status')).toHaveText('Sent')
  await expect(page.getByTestId('disclosed-details')).toHaveText(
    `Name:${FULL_NAME}Email:${PERSONA.email}Address:${ADDRESS_LINE}Country:Australia`
  )
  // The page of a submitted request still names the form it went through.
  await expect(page.getByRole('main').getByRole('link', { name: FIXTURE_FORMS.optOutUrl })).toHaveAttribute(
    'href',
    FIXTURE_FORMS.optOutUrl
  )

  // A correction goes to the entry's other form: another link, no note, no recorded fields.
  await prepareRequest(page, FIXTURE_FORMS.name, {
    kind: /^Correct your information/,
    channel: /^Through the broker/,
    correction: 'You list my street number as 21. It should say 12.',
  })
  await expect(page.getByTestId('form-link')).toHaveAttribute('href', FIXTURE_FORMS.correctUrl)
  await expect(page.getByTestId('form-note')).toHaveCount(0)
  await expect(page.getByTestId('fields-not-recorded')).toBeVisible()
  await expect(page.getByTestId('recipient-changed')).toHaveCount(0)
  await expect(page.getByTestId('recipient-unavailable')).toHaveCount(0)
  await page.screenshot({ path: m3cEvidence('A-R7f-correction-goes-to-the-other-form.png'), fullPage: true })

  writeFileSync(
    m3cEvidence('A-R7-guided-page.log'),
    [
      `Stop-marketing request to ${FIXTURE_FORMS.name}: the form link's href is ${FIXTURE_FORMS.optOutUrl} (target _blank, rel noreferrer noopener; read, not opened).`,
      `"About this form: ${FIXTURE_FORMS.note}"`,
      'Fields: First name, Last name, Email, Country of residence (Australia), Street address, Suburb, State and Postcode each show the persona\'s value; Middle name says the profile has none; Apartment or unit says the address has no second line.',
      '"Details this request discloses": Name, Email, Address, Country. The same after it was recorded as submitted.',
      `Correction request to the same entry: the form link's href is ${FIXTURE_FORMS.correctUrl}; no note; "The fields of this form have not been recorded"; no notice that the recipient changed.`,
      '',
    ].join('\n')
  )
})

test('A-R7: registry:check refuses a kinds value outside honours, a kind no channel takes, and two forms for one kind', () => {
  const check = (dir: string) => {
    const result = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'registry-check.mjs'), dir], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    })
    return { status: result.status, output: `${result.stdout}${result.stderr}`.trim() }
  }
  const lines: string[] = []
  const copy = mkdtempSync(join(tmpdir(), 'remove-me-registry-kinds-'))
  try {
    // The made-up brokers with the shipped rule pack: sound.
    cpSync(join(REPO_ROOT, 'test-fixtures', 'registry'), copy, { recursive: true })
    cpSync(join(REPO_ROOT, 'registry', 'rules'), join(copy, 'rules'), { recursive: true })
    const file = join(copy, 'brokers', 'example-forms-au.yaml')
    const original = readFileSync(file, 'utf8')
    const sound = check(copy)
    lines.push('$ node scripts/registry-check.mjs <the made-up brokers and the shipped rule pack>', sound.output, `exit code: ${sound.status}`, '')
    expect(sound.status).toBe(0)
    expect(sound.output).toMatch(/Registry OK: 2 brokers, 1 rule pack/)

    // 1. A channel that takes a kind the entry does not honour.
    writeFileSync(file, original.replace('honours: [stop_marketing, access, correction]', 'honours: [stop_marketing, access]'))
    const outside = check(copy)
    lines.push('# honours no longer lists correction, which two channels still take', outside.output, `exit code: ${outside.status}`, '')
    expect(outside.status).toBe(1)
    expect(outside.output).toContain(file)
    expect(outside.output).toMatch(/takes `correction`, which the entry's `honours` does not list/)

    // 2. A kind the entry honours that no channel takes.
    writeFileSync(file, original.replace('    kinds: [access, correction]', '    kinds: [correction]').replace('    kinds: [access]\n', '    kinds: [correction]\n'))
    const untaken = check(copy)
    lines.push('# no channel takes access any more', untaken.output, `exit code: ${untaken.status}`, '')
    expect(untaken.status).toBe(1)
    expect(untaken.output).toMatch(/honours `access`, and no channel takes it/)

    // 3. Two web forms that could both take the same kind.
    writeFileSync(file, original.replace('    kinds: [correction]\n', '    kinds: [correction, stop_marketing]\n'))
    const twoForms = check(copy)
    lines.push('# both forms take stop_marketing', twoForms.output, `exit code: ${twoForms.status}`, '')
    expect(twoForms.status).toBe(1)
    expect(twoForms.output).toMatch(/More than one web form could take `stop_marketing`/)

    // 4. A note with a link in it.
    writeFileSync(file, original.replace('Choose the one about marketing.', 'See https://forms.example.test/help first.'))
    const linked = check(copy)
    lines.push('# the form note carries a link', linked.output, `exit code: ${linked.status}`, '')
    expect(linked.status).toBe(1)
    expect(linked.output).toMatch(/plain text: no link/)
  } finally {
    rmSync(copy, { recursive: true, force: true })
    writeFileSync(m3cEvidence('A-R7-registry-check.log'), [...lines, ''].join('\n').replaceAll(copy, '<copy>'))
  }
})

test('nothing in these checks left the app, and no shipped entry was changed', async () => {
  expect(outside).toEqual([])
  // The forms of the made-up broker were never opened: the browser asked for nothing at example.test.
  const log = readFileSync(app.logPath, 'utf8')
  for (const secret of [PERSONA.lastName, PERSONA.email, 'Banksia', '491570156']) expect(log).not.toContain(secret)
  // No shipped broker file names kinds, form fields beyond what M2 recorded, or a note: that data is the owner's to add.
  const shipped = spawnSync('git', ['status', '--porcelain', '--', 'registry/brokers'], { cwd: REPO_ROOT, encoding: 'utf8' })
  expect(shipped.stdout.trim()).toBe('')
  const named = spawnSync('git', ['grep', '-l', '-E', '^\\s+(kinds|form_note):', '--', 'registry/brokers'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
  expect(named.stdout.trim()).toBe('')
  writeFileSync(
    m3cEvidence('A-R7-no-outside-requests.log'),
    'During A-R7 the browser asked for nothing outside the app (the made-up broker\'s forms were read as href values and never opened). `git status` shows no change under registry/brokers, and no file there carries `kinds` or `form_note`.\n'
  )
})
