/**
 * M2 runtime checklist, Part B: B-R1 to B-R7, through the real pages, and
 * the fix round's checks for findings I2 to I4.
 *
 * Two servers, one after the other:
 *
 * 1. The registry as shipped (B-R1, B-R2, B-R4, B-R5, B-R6, B-R7, the I3
 *    checks, and a correction to a shipped entry by email). Thirteen
 *    source-checked Australian entries; several honour a correction, and
 *    between them they offer email, post (some to an address outside
 *    Australia) and web forms, most with fields that are not recorded.
 * 2. The registry plus the made-up broker of `test-fixtures/registry/`
 *    (B-R3 and two more). One entry that has all of it at once (a
 *    correction, a choice of email, post or form, a postal address outside
 *    Australia, a form with no recorded fields), so these checks do not
 *    change when a real company's entry does. The fixture is not a real
 *    company and is never shipped.
 *
 * Only the fake persona is typed in. Nothing here contacts a broker: links
 * to a broker's site and `mailto:` links are read, never followed (a press
 * on a `mailto:` link is recorded and stopped), and the tests fail if the
 * browser asks for anything outside the app.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  BASE_URL,
  FIXTURE_BROKER,
  PERSONA,
  VERIFIED_BROKERS,
  evidence,
  fixEvidence,
  startApp,
  type AppServer,
} from './support/app'
import { REQUEST_URL, completeOnboarding, openPrepareForm, prepareRequest, setUpVault } from './support/flows'

test.describe.configure({ mode: 'serial' })

const EQUIFAX = 'Equifax Australia Marketing Services'
const EQUIFAX_LEGAL = 'Equifax Australia Marketing Services Pty Limited'
const EQUIFAX_EMAIL = 'customercomplaintsAU@equifax.com'
const EXPERIAN = 'Experian Australia'
const EXPERIAN_FORM = 'https://www.experian.com.au/data-and-marketing/consumer-opt-out'
const LIVERAMP = 'LiveRamp Australia'
const LIVERAMP_FORM = 'https://submit-irm.trustarc.com/services/validation/5cd95301-1855-4698-8929-3b7e5e14750b'
const ACXIOM = 'Acxiom Australia'
const THRYV = 'White Pages Australia (Thryv)'
const THRYV_EMAIL = 'ThryvPrivacy_au@thryv.com'
const FULL_NAME = `${PERSONA.firstName} ${PERSONA.lastName}`
const ADDRESS_LINE = '12 Banksia Street, Paddington QLD 4064, Australia'
const MOBILE_INTERNATIONAL = '+61 491 570 156'
const REF_PATTERN = /^RM-[2-9A-HJKMNP-Z]{6}$/
const CHECKED_NOTICE = "The wording was checked against the regulator's published text on 1 December 2026"
const CHANGED_NOTICE = 'You have changed the wording.'
/** The categories as the Brokers page words them. */
const CATEGORIES = [
  'People search',
  'Marketing data',
  'Financial data',
  'Recruitment',
  'Risk and identity checks',
  'Business contact data',
  'Property data',
]

/** A kind as the Brokers page lists it, and the choice on the prepare form that asks for it. */
const KIND_CHOICE: Record<string, RegExp> = {
  'Stop direct marketing': /^Stop direct marketing and name the source \(APP 7\)/,
  // No request of its own: the stop-marketing request asks for the source too.
  'Name the source of your information': /^Stop direct marketing and name the source \(APP 7\)/,
  'Give access to your information': /^Give access to your information \(APP 12\)/,
  'Correct your information': /^Correct your information \(APP 13\)/,
}

/** A channel as the Brokers page names it, and as the prepare form offers it. */
const CHANNEL_CHOICE: Record<string, string> = {
  Email: 'By email, from your own mailbox',
  Post: 'By post',
  'Web form': 'Through the broker’s own web form',
}

const ONLY_WAY = 'This broker takes this request no other way.'

/** A local calendar date `offset` days from today. */
function day(offset: number): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
}

function iso(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** For example `1 December 2026`. */
function long(date: Date): string {
  return `${date.getDate()} ${date.toLocaleDateString('en-AU', { month: 'long' })} ${date.getFullYear()}`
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

function closing(ref: string): string[] {
  return ['', `Please quote reference ${ref} in your reply.`, '', 'Yours faithfully,', FULL_NAME]
}

/**
 * The access letter as the M2 brief words it (checked against the OAIC's
 * published text of APP 12). Its own copy, so the app's template is compared
 * with the brief and not with itself.
 */
function accessLetter(ref: string): { subject: string; body: string } {
  return {
    subject: `Request for access to my personal information under Australian Privacy Principle 12 (ref ${ref})`,
    body: [
      ...opening(EQUIFAX_LEGAL, [`Name: ${FULL_NAME}`, `Email: ${PERSONA.email}`]),
      'Under Australian Privacy Principle 12.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request access to all of the personal information you hold about me, including any marketing segments, scores or inferences linked to me.',
      '',
      `Please give me access by sending a copy to ${PERSONA.email}. This is the manner of access I am requesting under Australian Privacy Principle 12.4.`,
      '',
      'Australian Privacy Principle 12.4 requires you to respond within a reasonable period. Under Australian Privacy Principle 12.8, any charge for giving access must not be excessive and must not apply to the making of this request. If you intend to charge, please tell me the amount before you go ahead. If you refuse access to any of the information, please give me your reasons in writing.',
      '',
      'If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.',
      ...closing(ref),
    ].join('\n'),
  }
}

/** The correction letter as the M2 brief words it (APP 13), around the person's own text. */
function correctionLetter(ref: string, recipient: string, details: string[], correction: string) {
  return {
    subject: `Request to correct my personal information under Australian Privacy Principle 13 (ref ${ref})`,
    body: [
      ...opening(recipient, details),
      'Under Australian Privacy Principle 13.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request that you correct the following personal information you hold about me, which is inaccurate, out of date, incomplete, irrelevant or misleading:',
      '',
      correction,
      '',
      'Under Australian Privacy Principle 13.2, I also request that you notify any other organisation to which you have disclosed this information of the correction.',
      '',
      'Australian Privacy Principle 13.5 requires you to respond within a reasonable period and not to charge me for making this request or for correcting the information. If you refuse, Australian Privacy Principle 13.3 requires you to give me written notice of your reasons and of how I can complain.',
      '',
      'If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.',
      ...closing(ref),
    ].join('\n'),
  }
}

function query<T>(file: string, sql: string): T[] {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

/** Reads a mailto link back the way a mail app does. `body` is absent when the link carries none. */
function readMailto(href: string): { to: string; subject: string; body?: string } {
  const match = /^mailto:([^?]*)\?subject=([^&]*)(?:&body=(.*))?$/.exec(href)
  if (!match) throw new Error('Not a mailto link with a subject')
  const read = { to: match[1], subject: decodeURIComponent(match[2]) }
  return match[3] === undefined ? read : { ...read, body: decodeURIComponent(match[3]) }
}

interface MailtoPress {
  href: string
  /** True when the page itself stopped the browser from following the link. */
  stopped: boolean
}

/**
 * Records every press on a `mailto:` link that reaches the browser, and
 * stops the browser from following it: these tests never open a mail app.
 * The listener sits on `window`, after the page's own handlers have run,
 * so `stopped` says what the page decided.
 */
async function watchMailto(page: Page): Promise<void> {
  await page.evaluate(() => {
    const store = window as unknown as { mailtoPresses: MailtoPress[] }
    store.mailtoPresses = []
    window.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('a[href^="mailto:"]') : null
      if (!target) return
      store.mailtoPresses.push({ href: target.getAttribute('href') ?? '', stopped: event.defaultPrevented })
      event.preventDefault()
    })
  })
}

function mailtoPresses(page: Page): Promise<MailtoPress[]> {
  return page.evaluate(() => (window as unknown as { mailtoPresses: MailtoPress[] }).mailtoPresses)
}

/** Reads an .eml file: its headers (unfolded) and its quoted-printable body, decoded. */
function readEml(eml: string): { headers: Record<string, string>; body: string } {
  const split = eml.indexOf('\r\n\r\n')
  const headers: Record<string, string> = {}
  for (const line of eml.slice(0, split).split(/\r\n(?![ \t])/)) {
    const colon = line.indexOf(':')
    headers[line.slice(0, colon)] = line.slice(colon + 1).trim().replace(/\r\n /g, ' ')
  }
  const raw = eml.slice(split + 4).replace(/=\r\n/g, '')
  const bytes: number[] = []
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === '=') {
      bytes.push(parseInt(raw.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      bytes.push(raw.charCodeAt(i))
    }
  }
  return { headers, body: Buffer.from(bytes).toString('utf8') }
}

interface Session {
  app: AppServer
  context: BrowserContext
  page: Page
  /** Every address the browser asked for outside the app. Must stay empty. */
  outside: string[]
  dbFile(): string
}

async function startSession(
  browser: import('@playwright/test').Browser,
  label: string,
  fixtureBrokers: boolean
): Promise<Session> {
  const app = await startApp({ label, fixtureBrokers })
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  const outside: string[] = []
  context.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE_URL) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
  })
  const page = await context.newPage()
  await setUpVault(page)
  await completeOnboarding(page, 'full')
  return { app, context, page, outside, dbFile: () => join(app.dataDir, 'remove-me.db') }
}

/** Waits until the request page's scripts have taken over, so typing is not lost. */
async function draftReady(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Discard draft' })).toBeEnabled()
}

function row(page: Page, ref: string) {
  return page.locator(`[data-testid="request-row"][data-ref="${ref}"]`)
}

test.describe('with the registry as shipped', () => {
  let session: Session
  let page: Page
  let scratch: string

  /** The access request to Equifax made in B-R2 and used by the checks after it. */
  const access = { url: '', ref: '', subject: '', body: '' }

  test.beforeAll(async ({ browser }) => {
    session = await startSession(browser, 'requests', false)
    page = session.page
    scratch = mkdtempSync(join(tmpdir(), 'remove-me-e2e-requests-'))
  })

  test.afterAll(async () => {
    await session?.context.close()
    await session?.app.stop()
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  })

  test('B-R1: /brokers lists only the verified Australian entries; the control reveals the US entries read-only', async () => {
    await page.goto('/brokers')

    // The list proper: the entries checked against the companies' own sites.
    const articles = page.getByRole('article')
    await expect(articles).toHaveCount(VERIFIED_BROKERS)
    const verifiedNames = (await articles.getByRole('heading').allInnerTexts()).map((name) => name.trim())
    expect(verifiedNames).toHaveLength(VERIFIED_BROKERS)
    for (const name of [EQUIFAX, EXPERIAN, LIVERAMP, ACXIOM, THRYV]) expect(verifiedNames).toContain(name)
    for (const article of await articles.all()) await expect(article).toContainText('Last verified 1 December 2026')
    await expect(page.getByRole('article', { name: EQUIFAX })).toContainText('Last verified 1 December 2026')
    await expect(page.getByRole('article', { name: EXPERIAN })).toContainText('Last verified 1 December 2026')
    await expect(page.getByRole('link', { name: /^Prepare request for / })).toHaveCount(VERIFIED_BROKERS)

    // The rest is behind a control, closed until asked for.
    const unverified = page.getByTestId('unverified-entries')
    const control = unverified.locator('summary')
    await expect(control).toHaveText('Show unverified entries (59)')
    await expect(unverified.getByTestId('unverified-entry').first()).toBeHidden()
    await expect(page.getByText('Spokeo', { exact: true })).toBeHidden()
    await page.screenshot({ path: evidence('B-R1a-brokers-verified-only.png'), fullPage: true })

    await control.click()
    const entries = unverified.getByTestId('unverified-entry')
    await expect(entries).toHaveCount(59)
    await expect(entries.first()).toBeVisible()
    await expect(unverified.getByTestId('unverified-warning')).toContainText('Nobody has checked these entries.')
    await expect(unverified.getByTestId('unverified-warning')).toContainText(
      "Imported from the project's original seed list (January 2026). Never checked against the company's site."
    )
    for (const name of ['Spokeo', 'Epsilon', 'WhitePages']) {
      await expect(entries.filter({ hasText: name }).first()).toContainText('(US)')
    }
    // Each entry is a name, a country, a site and a category, and nothing else.
    const lines = (await entries.allInnerTexts()).map((text) => text.split('\n').map((line) => line.trim()).filter(Boolean))
    for (const entry of lines) {
      expect(entry, entry[0]).toHaveLength(3)
      expect(entry[0]).toMatch(/ \(US\)$/)
      expect(entry[1]).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
      expect(CATEGORIES, entry[0]).toContain(entry[2])
    }
    expect(lines).toContainEqual(['Spokeo (US)', 'spokeo.com', 'People search'])
    expect(lines).toContainEqual(['Epsilon (US)', 'epsilon.com', 'Marketing data'])

    // Read-only: nothing to press, nothing to follow, and no contact detail at all.
    await expect(unverified.getByRole('link')).toHaveCount(0)
    await expect(unverified.getByRole('button')).toHaveCount(0)
    await expect(unverified.locator('input, textarea, select')).toHaveCount(0)
    const listed = await unverified.innerText()
    expect(listed).not.toMatch(/@/)
    expect(listed).not.toMatch(/[a-z][a-z0-9+.-]*:\/\/|\bwww\./i)
    expect(listed).not.toMatch(/\+?\d(?:[\s().-]*\d){6,}/)
    expect(listed).not.toMatch(/said to|requests by|web form|email|post\b/i)
    // The unchecked details are not in the page at all, shown or not.
    const html = await page.content()
    for (const gone of ['optout@epsilon', 'privacy@corelogic', 'support@pipl', '1-855-723-0243', 'spokeo.com/optout']) {
      expect(html, gone).not.toContain(gone)
    }
    // Still only the verified brokers can have a request prepared.
    await expect(page.getByRole('link', { name: /^Prepare request for / })).toHaveCount(VERIFIED_BROKERS)
    expect(await page.getByRole('main').innerText()).not.toMatch(/delet|eras/i)
    await page.screenshot({ path: evidence('B-R1b-unverified-entries-shown.png'), fullPage: true })
    await page.screenshot({ path: fixEvidence('I2-a-unverified-entries-name-country-site-category.png'), fullPage: true })
    writeFileSync(
      fixEvidence('I2-unverified-list.log'),
      [
        `The unverified list on /brokers, as shown (${lines.length} entries): name (country) | site | category.`,
        ...lines.map((entry) => entry.join(' | ')),
        '',
        'In the list: no "@", no web address, no run of seven or more digits, no channel named, 0 links, 0 buttons, 0 inputs.',
        'In the page source: none of the three seed email addresses, the seed phone number or a seed form link.',
        '',
      ].join('\n')
    )

    // An unverified entry can never be prepared, even by typing its address.
    for (const slug of ['us-spokeo', 'us-epsilon']) {
      const response = await page.goto(`/brokers/${slug}/prepare`)
      expect(response?.status(), slug).toBe(404)
      await expect(page.getByRole('button', { name: 'Prepare request' })).toHaveCount(0)
    }
    expect(query(session.dbFile(), 'SELECT id FROM requests')).toHaveLength(0)

    writeFileSync(
      evidence('B-R1-brokers.log'),
      [
        `Verified entries listed, read from the page (${verifiedNames.length}), each "Last verified 1 December 2026": ${verifiedNames.join('; ')}.`,
        'Control "Show unverified entries (59)": closed at first; opened, it lists 59 entries, each with a name, (US), a site and a category and nothing else.',
        'Inside the unverified list: 0 links, 0 buttons, 0 inputs, no email address, no web address, no phone number, no channel named.',
        '/brokers/us-spokeo/prepare and /brokers/us-epsilon/prepare answer 404; no request row exists.',
        '',
      ].join('\n')
    )
  })

  test('I3: every kind the Brokers page lists for a broker can be prepared, by every channel the page gives for it', async () => {
    await page.goto('/brokers')
    const section = (article: import('@playwright/test').Locator, title: string) =>
      article.locator('dt', { hasText: title }).locator('xpath=following-sibling::dd[1]')

    // Each channel with the kinds its "Only for: ..." line names, or null when it takes every kind listed.
    const listed: Array<{
      name: string
      kinds: string[]
      channels: Array<{ label: string; onlyFor: string | null }>
      href: string
    }> = []
    for (const article of await page.getByRole('article').all()) {
      const name = (await article.getByRole('heading').innerText()).trim()
      listed.push({
        name,
        kinds: await section(article, 'What you can ask for').getByRole('listitem').allInnerTexts(),
        channels: await section(article, 'How to reach it')
          .locator('p.font-medium')
          .evaluateAll((labels) =>
            labels.map((label) => ({
              label: (label.textContent ?? '').trim(),
              onlyFor: label.parentElement?.querySelector('[data-testid="channel-kinds"]')?.textContent?.toLowerCase() ?? null,
            }))
          ),
        href: (await article.getByRole('link', { name: `Prepare request for ${name}` }).getAttribute('href')) ?? '',
      })
    }
    expect(listed).toHaveLength(VERIFIED_BROKERS)

    const lines: string[] = []
    for (const broker of listed) {
      expect(broker.kinds.length, broker.name).toBeGreaterThan(0)
      expect(broker.channels.length, broker.name).toBeGreaterThan(0)
      // The stop-marketing request also asks for the source, so "name the source" goes wherever that request goes.
      const takes = (channel: { onlyFor: string | null }, kind: string) =>
        channel.onlyFor === null ||
        channel.onlyFor.includes((kind === 'Name the source of your information' ? 'Stop direct marketing' : kind).toLowerCase())

      await page.goto(broker.href)
      await expect(page.getByRole('button', { name: 'Prepare request' })).toBeEnabled()
      const how = page.getByRole('group', { name: 'How it will go' })

      for (const kind of broker.kinds.map((text) => text.trim())) {
        const choice = page.getByRole('radio', { name: KIND_CHOICE[kind] })
        await expect(choice, `${broker.name}: ${kind}`).toHaveCount(1)
        await choice.check()

        // One channel is stated; several are a choice. Either way: exactly the channels the Brokers page gives.
        const offered =
          (await how.getByRole('radio').count()) > 0
            ? (await how.locator('label').allInnerTexts()).map((text) => text.trim())
            : [(await how.locator('p').first().innerText()).replace(` ${ONLY_WAY}`, '').replace(/\.$/, '').trim()]
        const expected = [
          ...new Set(broker.channels.filter((channel) => takes(channel, kind)).map((channel) => CHANNEL_CHOICE[channel.label])),
        ].sort()
        expect(expected.length, `${broker.name}: ${kind}`).toBeGreaterThan(0)
        expect([...offered].sort(), `${broker.name}: ${kind}`).toEqual(expected)
        // "No other way" is said only when there is no other way.
        await expect(how.getByText(ONLY_WAY), `${broker.name}: ${kind}`).toHaveCount(expected.length === 1 ? 1 : 0)
        lines.push(`${broker.name} | ${kind} | ${offered.join('; ')}${expected.length === 1 ? ' (stated as the only way)' : ''}`)
      }
      // Nothing is offered that the page does not list.
      const choices = await page.getByRole('group', { name: 'What to ask for' }).getByRole('radio').count()
      expect(choices, broker.name).toBe(new Set(broker.kinds.map((kind) => String(KIND_CHOICE[kind.trim()]))).size)
    }

    expect(query(session.dbFile(), 'SELECT id FROM requests')).toHaveLength(0)
    writeFileSync(
      fixEvidence('I3-every-listed-kind-can-be-prepared.log'),
      [
        `Read from /brokers and from each broker's prepare form (${listed.length} verified brokers).`,
        'Broker | kind listed under "What you can ask for" | channels the prepare form offers for it',
        ...lines,
        '',
        'For every broker the channels offered for each kind equal the channels under "How to reach it" that take that kind.',
        '',
      ].join('\n')
    )
  })

  test('B-R2: an access request to Equifax by email with only name and email ticked has the exact APP 12 wording and no address', async () => {
    await openPrepareForm(page, EQUIFAX)

    // The name and the contact email are ticked and cannot be unticked; everything else starts off.
    const always = page.getByRole('checkbox', { name: /always given/ })
    await expect(always).toHaveCount(2)
    for (const box of await always.all()) {
      await expect(box).toBeChecked()
      await expect(box).toBeDisabled()
    }
    const optional = [PERSONA.formerName, PERSONA.oldEmail, MOBILE_INTERNATIONAL, ADDRESS_LINE]
    for (const detail of optional) await expect(page.getByRole('checkbox', { name: detail })).not.toBeChecked()
    await expect(page.getByRole('checkbox')).toHaveCount(6)

    await page.getByRole('radio', { name: /^Give access to your information \(APP 12\)/ }).check()
    await expect(page.getByRole('radio', { name: /^By email/ })).toBeChecked()
    // Equifax's entry does not list correction, so it is not offered.
    await expect(page.getByRole('radio', { name: /^Correct your information/ })).toHaveCount(0)
    await page.screenshot({ path: evidence('B-R2a-prepare-form-access.png'), fullPage: true })

    await page.getByRole('button', { name: 'Prepare request' }).click()
    await expect(page).toHaveURL(REQUEST_URL)
    await expect(page.getByRole('heading', { name: `Request to ${EQUIFAX}`, exact: true })).toBeVisible()
    access.url = page.url()
    access.ref = (await page.getByTestId('request-ref').innerText()).trim()
    expect(access.ref).toMatch(REF_PATTERN)

    const expected = accessLetter(access.ref)
    await expect(page.getByLabel('Subject')).toHaveValue(expected.subject)
    await expect(page.getByLabel('Letter')).toHaveValue(expected.body)
    access.subject = expected.subject
    access.body = expected.body

    // Nothing that was left unticked is in the letter or anywhere on the page.
    const letter = await page.getByLabel('Letter').inputValue()
    const shown = await page.getByRole('main').innerText()
    for (const undisclosed of ['Banksia', 'Paddington', '4064', '491 570 156', '491570156', PERSONA.oldEmail, 'Ashgrove']) {
      expect(letter, undisclosed).not.toContain(undisclosed)
      expect(shown, undisclosed).not.toContain(undisclosed)
    }
    await expect(page.getByTestId('disclosed-details')).toHaveText(`Name:${FULL_NAME}Email:${PERSONA.email}`)
    await expect(page.getByTestId('recipient-email')).toHaveText(EQUIFAX_EMAIL)
    await expect(page.getByTestId('request-status')).toHaveText('Draft')
    await expect(page.getByTestId('wording-notice')).toContainText(CHECKED_NOTICE)
    expect(`${shown}\n${letter}`).not.toMatch(/delet|eras/i)

    expect(query(session.dbFile(), 'SELECT kind, channel, status, template_id, template_version FROM requests')).toEqual([
      { kind: 'access', channel: 'email', status: 'draft', template_id: 'au-app12', template_version: 1 },
    ])
    await page.screenshot({ path: evidence('B-R2b-access-letter.png'), fullPage: true })
    writeFileSync(evidence('B-R2-letter-as-shown.txt'), `Subject: ${expected.subject}\n\n${letter}\n`)
  })

  test('B-R4: preparing the same broker and kind again returns the same draft; discarding a draft removes it', async () => {
    // The form says so before anything is pressed.
    await openPrepareForm(page, EQUIFAX)
    await expect(page.getByTestId('open-draft-note')).toHaveCount(0) // stop marketing: no draft yet
    await page.getByRole('radio', { name: /^Give access/ }).check()
    await expect(page.getByTestId('open-draft-note')).toContainText('You already have a draft of this request')
    await page.screenshot({ path: evidence('B-R4a-open-draft-offered.png'), fullPage: true })

    await page.getByRole('button', { name: 'Open the draft' }).click()
    await expect(page).toHaveURL(access.url)
    await expect(page.getByTestId('request-ref')).toHaveText(access.ref)
    await expect(page.getByLabel('Letter')).toHaveValue(access.body)
    expect(query(session.dbFile(), 'SELECT id FROM requests')).toHaveLength(1)
    await page.screenshot({ path: evidence('B-R4b-same-draft-reopened.png'), fullPage: true })

    // Another kind to the same broker is another request.
    const marketingUrl = await prepareRequest(page, EQUIFAX, { kind: /^Stop direct marketing/ })
    expect(marketingUrl).not.toBe(access.url)
    const marketingRef = (await page.getByTestId('request-ref').innerText()).trim()
    expect(query(session.dbFile(), 'SELECT id FROM requests')).toHaveLength(2)
    expect(query(session.dbFile(), 'SELECT id FROM request_events')).toHaveLength(2)

    // Discard it: asked once, then gone with its history.
    await page.getByRole('button', { name: 'Discard draft' }).click()
    await expect(page.getByText('Discard this draft?')).toBeVisible()
    await page.getByRole('button', { name: 'Keep the draft' }).click()
    await expect(page).toHaveURL(marketingUrl)
    expect(query(session.dbFile(), 'SELECT id FROM requests')).toHaveLength(2)

    await page.getByRole('button', { name: 'Discard draft' }).click()
    await page.screenshot({ path: evidence('B-R4c-discard-asked.png'), fullPage: true })
    await page.getByRole('button', { name: 'Yes, discard it' }).click()
    await expect(page).toHaveURL(/\/requests$/)
    await expect(page.getByTestId('request-row')).toHaveCount(1)
    await expect(row(page, access.ref)).toBeVisible()
    await expect(row(page, marketingRef)).toHaveCount(0)

    expect(query(session.dbFile(), 'SELECT ref_token FROM requests')).toEqual([{ ref_token: access.ref }])
    expect(query(session.dbFile(), 'SELECT type FROM request_events')).toEqual([{ type: 'created' }])
    expect((await page.goto(marketingUrl))?.status()).toBe(404)
    await page.goto('/requests')
    await page.screenshot({ path: evidence('B-R4d-draft-discarded.png'), fullPage: true })

    writeFileSync(
      evidence('B-R4-reopen-and-discard.log'),
      [
        `"Prepare request" for ${EQUIFAX}, access, a second time: the same page and reference ${access.ref}; still 1 request row.`,
        `A stop-marketing request to the same broker was a new draft (${marketingRef}): 2 request rows, 2 events.`,
        `After "Discard draft" → "Yes, discard it": 1 request row (${access.ref}), 1 event; the discarded request's page answers 404.`,
        '',
      ].join('\n')
    )
  })

  test('B-R7: editing the body replaces the wording notice with the changed-wording notice', async () => {
    await page.goto(access.url)
    await draftReady(page)
    await expect(page.getByTestId('wording-notice')).toContainText(CHECKED_NOTICE)
    await expect(page.getByTestId('changed-wording-notice')).toHaveCount(0)
    await page.screenshot({ path: evidence('B-R7a-wording-checked.png'), fullPage: true })

    // One changed word, before anything is saved.
    const edited = access.body.replace('I request access to all of', 'I request access to most of')
    expect(edited).not.toBe(access.body)
    await page.getByLabel('Letter').fill(edited)
    await expect(page.getByTestId('changed-wording-notice')).toContainText(CHANGED_NOTICE)
    await expect(page.getByTestId('changed-wording-notice')).toContainText('not your changes')
    await expect(page.getByTestId('wording-notice')).toHaveCount(0)
    await expect(page.getByText(CHECKED_NOTICE)).toHaveCount(0)
    await page.screenshot({ path: evidence('B-R7b-wording-changed.png'), fullPage: true })

    // It is the stored body that counts: saved and reloaded, the notice is the same.
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()
    await page.reload()
    await draftReady(page)
    await expect(page.getByLabel('Letter')).toHaveValue(edited)
    await expect(page.getByTestId('changed-wording-notice')).toContainText(CHANGED_NOTICE)
    await expect(page.getByTestId('wording-notice')).toHaveCount(0)

    // Changing the subject alone is not a change of wording; putting the body back restores the notice.
    await page.getByLabel('Letter').fill(access.body)
    await page.getByLabel('Subject').fill(`${access.subject} [my copy]`)
    await expect(page.getByTestId('wording-notice')).toContainText(CHECKED_NOTICE)
    await expect(page.getByTestId('changed-wording-notice')).toHaveCount(0)
    await page.getByLabel('Subject').fill(access.subject)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible()
    await page.screenshot({ path: evidence('B-R7c-wording-restored.png'), fullPage: true })

    // A body of nothing but spaces cannot be saved.
    await page.getByLabel('Letter').fill('   \n \n')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'The letter is empty.' })).toBeVisible()
    await page.reload()
    await draftReady(page)
    await expect(page.getByLabel('Letter')).toHaveValue(access.body)
  })

  test('B-R5 (I4): "Open in mail app" always works: a long letter is copied and the mail app opened with recipient and subject, a short one travels in the link; the .eml has the right headers', async () => {
    await page.goto(access.url)
    await draftReady(page)
    await watchMailto(page)

    // The letter as written is too long for a link. The button is on all the same: its link
    // carries the recipient and the subject only, and the line under it says what a press will do.
    const link = page.getByTestId('mailto-link')
    await expect(link).toBeVisible()
    await expect(link).toHaveText('Open in mail app')
    await expect(page.getByRole('button', { name: 'Open in mail app' })).toHaveCount(0)
    const opening = `mailto:${EQUIFAX_EMAIL}?subject=${encodeURIComponent(access.subject)}`
    await expect(link).toHaveAttribute('href', opening)
    expect(readMailto(opening)).toEqual({ to: EQUIFAX_EMAIL, subject: access.subject })
    for (const personal of [PERSONA.firstName, PERSONA.lastName, 'example.test']) {
      expect(decodeURIComponent(opening), personal).not.toContain(personal)
    }
    await expect(page.getByTestId('mailto-copies')).toHaveText(
      'This letter is too long to pass to your mail app, so it will be copied: paste it into the message.'
    )
    await expect(page.getByTestId('mailto-unavailable')).toHaveCount(0)
    await expect(page.getByTestId('mail-message')).toBeHidden()
    await page.screenshot({ path: evidence('B-R5a-mail-link-copies-long-letter.png'), fullPage: true })
    await page.screenshot({ path: fixEvidence('I4-a-long-letter-before-pressing.png'), fullPage: true })

    // Pressed: first the letter goes to the clipboard, then the link is followed.
    await page.evaluate(() => navigator.clipboard.writeText('not the letter'))
    await link.click()
    await expect(page.getByTestId('mail-message')).toHaveText(
      'Letter copied. Paste it into the message your mail app opens, check it, and send it from there.'
    )
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(access.body)
    await expect.poll(() => mailtoPresses(page)).toEqual([
      { href: opening, stopped: true }, // the person's press: held back until the copy is done
      { href: opening, stopped: false }, // then the page follows the link itself
    ])
    expect(page.url()).toBe(access.url)
    await page.screenshot({ path: fixEvidence('I4-b-long-letter-copied-and-mail-app-opened.png'), fullPage: true })

    // When the copy fails, it says so and the mail app is not opened.
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: () => Promise.reject(new Error('refused for the test')),
      })
    })
    await link.click()
    await expect(page.getByTestId('mail-message')).toHaveText(
      'The letter could not be copied in this browser, so your mail app was not opened. Use “Copy letter” or “Download .eml” instead.'
    )
    const afterFailure = await mailtoPresses(page)
    expect(afterFailure).toHaveLength(3)
    expect(afterFailure[2]).toEqual({ href: opening, stopped: true })
    // Given a moment, still nothing followed the link.
    await page.waitForTimeout(500)
    expect(await mailtoPresses(page)).toHaveLength(3)
    await page.screenshot({ path: fixEvidence('I4-c-copy-failed-mail-app-not-opened.png'), fullPage: true })
    await page.evaluate(() => {
      delete (navigator.clipboard as unknown as { writeText?: unknown }).writeText
    })

    // The .eml is made in the browser from what is on screen.
    const requests: string[] = []
    const watch = (request: import('@playwright/test').Request) => requests.push(`${request.method()} ${request.url()}`)
    page.on('request', watch)
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download .eml' }).click()
    const file = await download
    page.off('request', watch)
    expect(file.suggestedFilename()).toBe(`request-${access.ref}.eml`)
    const saved = join(scratch, file.suggestedFilename())
    await file.saveAs(saved)
    copyFileSync(saved, evidence('B-R5-request.eml'))

    const eml = readFileSync(saved, 'utf8')
    const message = readEml(eml)
    expect(message.headers).toEqual({
      To: EQUIFAX_EMAIL,
      Subject: access.subject,
      'X-Unsent': '1',
      'MIME-Version': '1.0',
      'Content-Type': 'text/plain; charset=UTF-8',
      'Content-Transfer-Encoding': 'quoted-printable',
    })
    expect(message.body).toBe(access.body.replace(/\n/g, '\r\n'))
    expect(/^[\x00-\x7f]*$/.test(eml)).toBe(true)
    // The letter went into a file, not into an address: no request left the page for it.
    expect(requests.filter((entry) => !entry.includes('blob:'))).toEqual([])
    expect(page.url()).toBe(access.url)

    // A short letter travels in the link itself: recipient, subject and body, and nothing is copied.
    const short = [
      'Dear Privacy Officer,',
      '',
      `Under Australian Privacy Principle 12.1, please send a copy of the personal information you hold about me to ${PERSONA.email}.`,
      '',
      `Please quote reference ${access.ref} in your reply.`,
      '',
      'Yours faithfully,',
      FULL_NAME,
    ].join('\n')
    await page.getByLabel('Letter').fill(short)
    await expect(page.getByTestId('mailto-copies')).toHaveCount(0)
    const href = (await link.getAttribute('href')) ?? ''
    expect(href.length).toBeLessThanOrEqual(1800)
    expect(readMailto(href)).toEqual({ to: EQUIFAX_EMAIL, subject: access.subject, body: short.replace(/\n/g, '\r\n') })
    await page.evaluate(() => navigator.clipboard.writeText('untouched'))
    await link.click()
    await expect.poll(async () => (await mailtoPresses(page)).length).toBe(4)
    expect((await mailtoPresses(page))[3]).toEqual({ href, stopped: false })
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('untouched')
    await page.screenshot({ path: evidence('B-R5b-mail-link-on-for-short-letter.png'), fullPage: true })
    await page.screenshot({ path: fixEvidence('I4-d-short-letter-travels-in-the-link.png'), fullPage: true })

    // At exactly 1,800 characters the body is still in the link; one more and it is copied instead.
    const room = 1800 - `${opening}&body=`.length
    await page.getByLabel('Letter').fill('x'.repeat(room))
    await expect(link).toHaveAttribute('href', `${opening}&body=${'x'.repeat(room)}`)
    await expect(page.getByTestId('mailto-copies')).toHaveCount(0)
    await page.getByLabel('Letter').fill('x'.repeat(room + 1))
    await expect(link).toHaveAttribute('href', opening)
    await expect(page.getByTestId('mailto-copies')).toBeVisible()

    // Nothing personal reached the address bar or the browser's storage.
    expect(page.url()).toBe(access.url)
    expect(page.url()).not.toContain(PERSONA.lastName)
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)

    const log = [
      `Letter as written (${access.body.length} characters; with the body the link would be ${`${opening}&body=${encodeURIComponent(access.body.replace(/\n/g, '\r\n'))}`.length} characters, over the limit of 1,800).`,
      `"Open in mail app" is a working link of ${opening.length} characters: ${opening}`,
      'Under it, before it is pressed: "This letter is too long to pass to your mail app, so it will be copied: paste it into the message."',
      'Pressed: the clipboard then held exactly the letter\'s body; the page held back the press, and after the copy followed the link itself (recipient and subject only).',
      'With the clipboard refusing: "The letter could not be copied in this browser, so your mail app was not opened. ..." and the link was not followed.',
      `Short letter (${short.length} characters): link of ${href.length} characters; decoded, it gives the recipient ${EQUIFAX_EMAIL}, the subject and the body on screen. Pressed: followed as an ordinary link; the clipboard was not touched.`,
      'A body that brings the link to exactly 1,800 characters stays in the link; one character more and the body is left out and copied instead.',
      `Download .eml: ${file.suggestedFilename()}, ${eml.length} bytes, ASCII only. Headers: ${JSON.stringify(message.headers)}`,
      'The decoded body equals the letter on screen, with CRLF line endings. No request left the page while it was made.',
      'The page address did not change, and localStorage and sessionStorage stayed empty.',
      'Every mailto press was recorded and then stopped by the test: no mail app was opened here. The .eml was not opened in a mail app either.',
      '',
    ].join('\n')
    writeFileSync(evidence('B-R5-mail.log'), log)
    writeFileSync(fixEvidence('I4-mail.log'), log)

    // Leave the draft as it was.
    await page.reload()
    await draftReady(page)
    await expect(page.getByLabel('Letter')).toHaveValue(access.body)
  })

  test('B-R6: the Experian form is guided: its link, each field with the persona\'s value and Copy, then "I\'ve submitted it"', async () => {
    await openPrepareForm(page, EXPERIAN)
    // One kind, one channel: the form says so, and no letter is promised.
    await expect(page.getByRole('radio')).toHaveCount(1)
    await expect(page.getByRole('radio', { name: /^Stop direct marketing and name the source \(APP 7\)/ })).toBeChecked()
    await expect(page.getByText('Through the broker’s own web form. This broker takes this request no other way.')).toBeVisible()
    await expect(page.getByText('No letter is written for a web form.')).toBeVisible()
    await page.getByRole('checkbox', { name: MOBILE_INTERNATIONAL }).check()
    await page.getByRole('checkbox', { name: ADDRESS_LINE }).check()
    await page.screenshot({ path: evidence('B-R6a-prepare-form-web-form.png'), fullPage: true })
    await page.getByRole('button', { name: 'Prepare request' }).click()

    await expect(page).toHaveURL(REQUEST_URL)
    await expect(page.getByRole('heading', { name: `Request to ${EXPERIAN}`, exact: true })).toBeVisible()
    const url = page.url()
    const ref = (await page.getByTestId('request-ref').innerText()).trim()
    await draftReady(page)

    // It says plainly that the app submits nothing, and there is no letter.
    await expect(page.getByTestId('no-submit-notice')).toContainText('This app does not submit anything.')
    await expect(page.getByLabel('Letter')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Copy letter' })).toHaveCount(0)
    await expect(page.getByTestId('wording-notice')).toHaveCount(0)

    // Experian's entry gives the form and nothing else, and the page says what the request is for.
    await expect(page.getByTestId('no-submit-notice')).toContainText(
      `${EXPERIAN} takes this request only through its own web form.`
    )
    await expect(page.getByTestId('form-asks')).toHaveText('stop using my details for marketing')
    await expect(page.getByTestId('form-correction')).toHaveCount(0)

    // The broker's form: a link for the person to open, never opened here.
    const link = page.getByTestId('form-link')
    await expect(link).toHaveAttribute('href', EXPERIAN_FORM)
    await expect(link).toHaveAttribute('target', '_blank')
    const rel = (await link.getAttribute('rel')) ?? ''
    expect(rel.split(/\s+/).sort()).toEqual(['noopener', 'noreferrer'])

    // Every field of the form, in the form's order, with the persona's value where one fits.
    const expected: Array<[string, string | null]> = [
      ['Email', PERSONA.email],
      ['Secondary Email Address', null],
      ['First Name', PERSONA.firstName],
      ['Last Name', PERSONA.lastName],
      // In international form, as a letter writes it.
      ['Mobile Phone', MOBILE_INTERNATIONAL],
      ['Address', ADDRESS_LINE],
      ['Comments', null],
    ]
    const fields = page.getByTestId('form-field')
    await expect(fields).toHaveCount(expected.length)
    for (const [index, [label, value]] of expected.entries()) {
      const field = fields.nth(index)
      await expect(field.locator('p').first()).toContainText(label)
      if (value === null) {
        await expect(field).toContainText('Nothing from your profile goes here.')
        await expect(field.getByRole('button')).toHaveCount(0)
        await expect(field.getByTestId('field-value')).toHaveCount(0)
      } else {
        await expect(field.getByTestId('field-value')).toHaveText(value)
        await page.evaluate(() => navigator.clipboard.writeText('not the value'))
        await field.getByRole('button', { name: `Copy ${label}` }).click()
        await expect(field.getByRole('status')).toHaveText('Copied.')
        expect(await page.evaluate(() => navigator.clipboard.readText()), label).toBe(value)
      }
    }
    await expect(fields.nth(0)).toContainText('the form requires this')
    // What was not ticked is not on the page.
    const shown = await page.getByRole('main').innerText()
    expect(shown).not.toContain(PERSONA.oldEmail)
    expect(shown).not.toContain('Ashgrove')
    expect(shown).not.toMatch(/delet|eras/i)
    await page.screenshot({ path: evidence('B-R6b-guided-form.png'), fullPage: true })

    // A date in the future is refused; then it is recorded as submitted two days ago.
    await expect(page.getByLabel('Date submitted')).toHaveValue(iso(day(0)))
    await page.getByLabel('Date submitted').fill(iso(day(3)))
    await page.getByRole('button', { name: 'I’ve submitted it' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'The sent date cannot be in the future.' })).toBeVisible()
    await expect(page).toHaveURL(url)

    await page.getByLabel('Date submitted').fill(iso(day(-2)))
    await page.getByRole('button', { name: 'I’ve submitted it' }).click()
    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(row(page, ref)).toContainText(EXPERIAN)
    await expect(row(page, ref).getByTestId('request-kind')).toContainText('Web form')
    await expect(row(page, ref).getByTestId('request-state')).toHaveText('Sent')
    await expect(row(page, ref).getByTestId('request-sent')).toHaveText(long(day(-2)))
    await expect(row(page, ref).getByTestId('request-due')).toHaveText(long(day(28)))
    await page.screenshot({ path: evidence('B-R6c-submitted-with-due-date.png'), fullPage: true })

    expect(
      query(session.dbFile(), `SELECT kind, channel, status, sent_at, due_at FROM requests WHERE ref_token = '${ref}'`)
    ).toEqual([
      { kind: 'stop_marketing', channel: 'web_form', status: 'sent', sent_at: iso(day(-2)), due_at: iso(day(28)) },
    ])

    // Afterwards the request is a record: what was done and when, nothing to press.
    await page.goto(url)
    await expect(page.getByTestId('request-status')).toHaveText('Sent')
    await expect(page.getByTestId('submitted-note')).toContainText(`on ${long(day(-2))}`)
    await expect(page.getByTestId('submitted-note')).toContainText('This app did not submit it')
    await expect(page.getByRole('button', { name: 'I’ve submitted it' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Discard draft' })).toHaveCount(0)
    await page.screenshot({ path: evidence('B-R6d-submitted-record.png'), fullPage: true })

    writeFileSync(
      evidence('B-R6-guided-form.log'),
      [
        `Link to the form: href ${EXPERIAN_FORM}, target _blank, rel "${rel}". Read, never opened.`,
        ...expected.map(([label, value]) =>
          value === null
            ? `Field "${label}": listed without a value.`
            : `Field "${label}": shows "${value}"; its Copy button put exactly that on the clipboard.`
        ),
        `"I've submitted it" with the date ${iso(day(-2))}: state Sent, reply due ${iso(day(28))} (30 days later).`,
        '',
      ].join('\n')
    )
  })

  test('I3: a form-only broker takes a correction and an access request through its form, with the correction text to copy', async () => {
    const correction = 'You list my year of arrival as 2011.\nIt should say 2012.'

    await openPrepareForm(page, LIVERAMP)
    // All three kinds its entry lists, each through the form, its only channel.
    await expect(page.getByRole('group', { name: 'What to ask for' }).getByRole('radio')).toHaveCount(3)
    await page.getByRole('radio', { name: KIND_CHOICE['Correct your information'] }).check()
    await expect(page.getByText(`${CHANNEL_CHOICE['Web form']}. ${ONLY_WAY}`)).toBeVisible()
    await expect(page.getByText('No letter is written for a web form.')).toBeVisible()
    await expect(page.getByTestId('correction-hint')).toContainText('for you to copy into the broker’s form')

    // A correction needs its text, whichever way it goes.
    await page.getByRole('button', { name: 'Prepare request' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Say what is wrong and what it should say.' })).toBeVisible()
    await page.getByLabel('What is wrong, and what it should say').fill(correction)
    await page.screenshot({ path: fixEvidence('I3-a-liveramp-correction-prepare-form.png'), fullPage: true })
    await page.getByRole('button', { name: 'Prepare request' }).click()

    await expect(page).toHaveURL(REQUEST_URL)
    await expect(page.getByRole('heading', { name: `Request to ${LIVERAMP}`, exact: true })).toBeVisible()
    const url = page.url()
    const ref = (await page.getByTestId('request-ref').innerText()).trim()
    await draftReady(page)

    // Nothing is submitted and no letter is written; the form is the broker's only channel.
    await expect(page.getByTestId('no-submit-notice')).toContainText('This app does not submit anything.')
    await expect(page.getByTestId('no-submit-notice')).toContainText(
      `${LIVERAMP} takes this request only through its own web form.`
    )
    await expect(page.getByLabel('Letter')).toHaveCount(0)
    await expect(page.getByTestId('form-link')).toHaveAttribute('href', LIVERAMP_FORM)
    await expect(page.getByTestId('form-link')).toHaveAttribute('rel', 'noreferrer noopener')
    // The form's fields were read from the form itself: its note and its eight fields, in the form's order.
    await expect(page.getByTestId('fields-not-recorded')).toHaveCount(0)
    await expect(page.getByTestId('form-note')).toContainText('Under "Type of Request" pick the line that matches your request.')
    const fields = page.getByTestId('form-field')
    await expect(fields).toHaveCount(8)
    await expect(fields.nth(1)).toContainText('First name')
    await expect(fields.nth(1).getByTestId('field-value')).toHaveText(PERSONA.firstName)
    await expect(fields.nth(5)).toContainText('Resident of')
    await expect(fields.nth(5).getByTestId('field-value')).toHaveText('Australia')
    await expect(fields.nth(6).getByTestId('field-value')).toHaveText(PERSONA.email)

    // What is being asked, in plain words, and the correction text with a Copy button.
    await expect(page.getByTestId('form-asks')).toHaveText('a correction')
    expect(await page.getByTestId('correction-text').innerText()).toBe(correction)
    await page.evaluate(() => navigator.clipboard.writeText('not the correction'))
    await page.getByTestId('form-correction').getByRole('button', { name: 'Copy your correction' }).click()
    await expect(page.getByTestId('form-correction').getByRole('status')).toHaveText('Copied.')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(correction)
    expect(await page.getByRole('main').innerText()).not.toMatch(/delet|eras/i)
    await page.screenshot({ path: fixEvidence('I3-b-liveramp-correction-guided-form.png'), fullPage: true })

    expect(
      query(session.dbFile(), `SELECT kind, legal_basis, channel, status, template_id FROM requests WHERE ref_token = '${ref}'`)
    ).toEqual([{ kind: 'correction', legal_basis: 'APP 13', channel: 'web_form', status: 'draft', template_id: 'web-form' }])
    // The correction text is sealed with the request: not readable in the file.
    const bytes = readFileSync(session.dbFile())
    for (const secret of ['year of arrival', 'It should say 2012']) expect(bytes.includes(secret), secret).toBe(false)

    // Recorded as submitted, the request keeps the text that was prepared.
    await page.getByRole('button', { name: 'I’ve submitted it' }).click()
    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(row(page, ref).getByTestId('request-state')).toHaveText('Sent')
    await page.goto(url)
    await expect(page.getByTestId('submitted-note')).toContainText('This app did not submit it')
    expect(await page.getByTestId('correction-text').innerText()).toBe(correction)
    await expect(page.getByRole('button', { name: 'I’ve submitted it' })).toHaveCount(0)

    // An access request through the same form: named as such, with no correction box.
    await prepareRequest(page, LIVERAMP, { kind: KIND_CHOICE['Give access to your information'] })
    await draftReady(page)
    const accessRef = (await page.getByTestId('request-ref').innerText()).trim()
    await expect(page.getByTestId('form-asks')).toHaveText('access to my information')
    await expect(page.getByTestId('form-correction')).toHaveCount(0)
    await expect(page.getByTestId('form-link')).toHaveAttribute('href', LIVERAMP_FORM)
    expect(await page.getByRole('main').innerText()).not.toMatch(/delet|eras/i)
    await page.screenshot({ path: fixEvidence('I3-c-liveramp-access-guided-form.png'), fullPage: true })
    expect(
      query(session.dbFile(), `SELECT kind, legal_basis, channel FROM requests WHERE ref_token = '${accessRef}'`)
    ).toEqual([{ kind: 'access', legal_basis: 'APP 12', channel: 'web_form' }])

    writeFileSync(
      fixEvidence('I3-liveramp-web-form.log'),
      [
        `${LIVERAMP} (its entry gives a web form only, and honours stop-marketing, access and correction).`,
        `Prepare form: 3 kinds offered; for a correction: "${CHANNEL_CHOICE['Web form']}. ${ONLY_WAY}"; without the correction text nothing is prepared.`,
        `Request ${ref}: kind correction, APP 13, channel web_form. The page says "This request is for: a correction", shows the correction text, and its Copy button put exactly that text on the clipboard.`,
        `Form link: href ${LIVERAMP_FORM}, rel "noreferrer noopener". Read, never opened; nothing was submitted.`,
        'The database file does not hold the correction text in readable form. After "I\'ve submitted it" the record still shows the text.',
        `Request ${accessRef}: kind access, APP 12, channel web_form. The page says "This request is for: access to my information" and has no correction box.`,
        'Neither page uses the words deletion or erasure.',
        '',
      ].join('\n')
    )
  })

  test('I3: a broker with a form and a postal address offers both for access, and neither page claims the form is the only way', async () => {
    await openPrepareForm(page, ACXIOM)
    await page.getByRole('radio', { name: KIND_CHOICE['Give access to your information'] }).check()
    const how = page.getByRole('group', { name: 'How it will go' })
    await expect(how.getByRole('radio')).toHaveCount(2)
    // With no email address, the web form is listed first and chosen to begin with; post comes last.
    await expect(how.getByRole('radio').first()).toHaveAccessibleName(CHANNEL_CHOICE['Web form'])
    await expect(how.getByRole('radio', { name: CHANNEL_CHOICE['Web form'] })).toBeChecked()
    await expect(how.getByRole('radio', { name: 'By post' })).not.toBeChecked()
    await expect(page.getByText(ONLY_WAY)).toHaveCount(0)
    await expect(page.getByText('No letter is written for a web form.')).toBeVisible()
    await page.screenshot({ path: fixEvidence('I3-d-acxiom-access-post-or-form.png'), fullPage: true })
    await page.getByRole('button', { name: 'Prepare request' }).click()

    await expect(page).toHaveURL(REQUEST_URL)
    await draftReady(page)
    const ref = (await page.getByTestId('request-ref').innerText()).trim()
    const notice = page.getByTestId('no-submit-notice')
    await expect(notice).toContainText('This app does not submit anything.')
    await expect(notice).toContainText(`This request goes through ${ACXIOM}’s own web form.`)
    await expect(notice).not.toContainText('only through')
    await expect(page.getByTestId('form-asks')).toHaveText('access to my information')
    const href = (await page.getByTestId('form-link').getAttribute('href')) ?? ''
    expect(href).toMatch(/^https:\/\/enterpriseot-privacy\.my\.onetrust\.com\/webform\//)
    expect(await page.getByRole('main').innerText()).not.toMatch(/delet|eras/i)
    await page.screenshot({ path: fixEvidence('I3-e-acxiom-access-guided-form.png'), fullPage: true })
    expect(
      query(session.dbFile(), `SELECT kind, legal_basis, channel FROM requests WHERE ref_token = '${ref}'`)
    ).toEqual([{ kind: 'access', legal_basis: 'APP 12', channel: 'web_form' }])

    writeFileSync(
      fixEvidence('I3-acxiom-post-or-form.log'),
      [
        `${ACXIOM}, access: the prepare form offers "${CHANNEL_CHOICE['Web form']}" (first, and selected to begin with) and "By post", and does not say "${ONLY_WAY}"`,
        `Left as it was: the web form. Request ${ref}: kind access, APP 12, channel web_form.`,
        `Its page says "This request goes through ${ACXIOM}’s own web form." and not that the form is the only way. Form link read, never opened: ${href}`,
        '',
      ].join('\n')
    )
  })

  test('I3: a form field whose detail was not chosen says so in good English', async () => {
    // Experian's earlier request was recorded as submitted, so this is a new draft. Nothing extra is ticked.
    await prepareRequest(page, EXPERIAN)
    await draftReady(page)
    const fields = page.getByTestId('form-field')
    await expect(fields.nth(4)).toContainText('You did not choose a phone number for this request.')
    await expect(fields.nth(5)).toContainText('You did not choose an address for this request.')
    expect(await page.getByRole('main').innerText()).not.toMatch(/\ba (address|email)/)
    await page.screenshot({ path: fixEvidence('I3-f-experian-detail-not-chosen.png'), fullPage: true })
  })

  test('B-R3 (shipped entry): a correction can be prepared for White Pages Australia (Thryv) by email', async () => {
    const correction = 'You list my street number as 21. It should say 12.'

    await openPrepareForm(page, THRYV)
    // Its entry lists access and correction, and one channel: email.
    await expect(page.getByRole('group', { name: 'What to ask for' }).getByRole('radio')).toHaveCount(2)
    await page.getByRole('radio', { name: KIND_CHOICE['Correct your information'] }).check()
    await expect(page.getByText(`${CHANNEL_CHOICE.Email}. ${ONLY_WAY}`)).toBeVisible()
    await expect(page.getByTestId('correction-hint')).toContainText('This goes into the letter as you write it.')
    await page.getByLabel('What is wrong, and what it should say').fill(correction)
    await page.screenshot({ path: evidence('B-R3c-shipped-entry-prepare-form-correction.png'), fullPage: true })
    await page.getByRole('button', { name: 'Prepare request' }).click()

    await expect(page).toHaveURL(REQUEST_URL)
    await expect(page.getByRole('heading', { name: `Request to ${THRYV}`, exact: true })).toBeVisible()
    await draftReady(page)
    const ref = (await page.getByTestId('request-ref').innerText()).trim()

    // The entry gives no legal name, so the letter is addressed to the name the registry has.
    const expected = correctionLetter(ref, THRYV, [`Name: ${FULL_NAME}`, `Email: ${PERSONA.email}`], correction)
    await expect(page.getByLabel('Subject')).toHaveValue(expected.subject)
    await expect(page.getByLabel('Letter')).toHaveValue(expected.body)
    await expect(page.getByTestId('recipient-email')).toHaveText(THRYV_EMAIL)
    await expect(page.getByTestId('wording-notice')).toContainText(CHECKED_NOTICE)
    // The address is read, never followed.
    await expect(page.getByTestId('mailto-link')).toHaveAttribute(
      'href',
      `mailto:${THRYV_EMAIL}?subject=${encodeURIComponent(expected.subject)}`
    )
    expect(await page.getByRole('main').innerText()).not.toMatch(/delet|eras/i)

    expect(
      query(session.dbFile(), `SELECT kind, legal_basis, channel, status, template_id, template_version FROM requests WHERE ref_token = '${ref}'`)
    ).toEqual([
      { kind: 'correction', legal_basis: 'APP 13', channel: 'email', status: 'draft', template_id: 'au-app13', template_version: 1 },
    ])
    expect(readFileSync(session.dbFile()).includes('street number')).toBe(false)
    await page.screenshot({ path: evidence('B-R3d-shipped-entry-correction-letter.png'), fullPage: true })

    writeFileSync(
      evidence('B-R3-shipped-correction.log'),
      [
        `Broker: ${THRYV}, an entry of the registry as shipped (honours access and correction; email only).`,
        `Request ${ref}: kind correction, APP 13, template au-app13 version 1, by email to ${THRYV_EMAIL} (read from the page, never written to).`,
        'The letter equals the brief\'s APP 13 wording around the correction text, with only the name and the contact email in the list of details.',
        'The database file does not hold the correction text in readable form.',
        '',
      ].join('\n')
    )
  })

  test('nothing in these checks left the app', async () => {
    expect(session.outside).toEqual([])
    const log = readFileSync(session.app.logPath, 'utf8')
    for (const secret of [PERSONA.lastName, PERSONA.email, 'Banksia', '491570156', '491 570 156']) {
      expect(log, secret).not.toContain(secret)
    }
    writeFileSync(
      evidence('B-no-outside-requests.log'),
      'With the registry as shipped: the browser asked for nothing outside the app during B-R1 to B-R7, and the server log holds none of the persona.\n'
    )
  })
})

test.describe('with the made-up broker of test-fixtures/registry', () => {
  let session: Session
  let page: Page

  const CORRECTION = 'You list my street number as 21. It should say 12 Banksia Street.'

  test.beforeAll(async ({ browser }) => {
    session = await startSession(browser, 'requests-fixture', true)
    page = session.page
  })

  test.afterAll(async () => {
    await session?.context.close()
    await session?.app.stop()
  })

  test('B-R3: a correction request with an address ticked holds the correction text and the address, and records what was disclosed', async () => {
    await openPrepareForm(page, FIXTURE_BROKER.name)
    await expect(page.getByTestId('needs-hint')).toHaveText(
      `${FIXTURE_BROKER.name} says it needs your name, email address and address.`
    )
    await page.getByRole('radio', { name: /^Correct your information \(APP 13\)/ }).check()
    // Email, post or the broker's own form: a choice, email first.
    await expect(page.getByRole('radio', { name: /^By email/ })).toBeChecked()
    await expect(page.getByRole('radio', { name: /^By post/ })).not.toBeChecked()
    await expect(page.getByRole('radio', { name: /^Through the broker/ })).not.toBeChecked()
    await expect(page.getByText(ONLY_WAY)).toHaveCount(0)
    await expect(page.getByTestId('correction-hint')).toContainText('This goes into the letter as you write it.')

    // Without saying what is wrong, nothing is prepared.
    await page.getByRole('button', { name: 'Prepare request' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Say what is wrong and what it should say.' })).toBeVisible()
    expect(query(session.dbFile(), 'SELECT id FROM requests')).toHaveLength(0)

    await page.getByRole('checkbox', { name: ADDRESS_LINE }).check()
    await page.getByLabel('What is wrong, and what it should say').fill(CORRECTION)
    await page.screenshot({ path: evidence('B-R3a-prepare-form-correction.png'), fullPage: true })
    await page.getByRole('button', { name: 'Prepare request' }).click()

    await expect(page).toHaveURL(REQUEST_URL)
    await expect(page.getByRole('heading', { name: `Request to ${FIXTURE_BROKER.name}`, exact: true })).toBeVisible()
    const url = page.url()
    const ref = (await page.getByTestId('request-ref').innerText()).trim()

    const expected = correctionLetter(
      ref,
      FIXTURE_BROKER.legalName,
      [`Name: ${FULL_NAME}`, `Email: ${PERSONA.email}`, `Address: ${ADDRESS_LINE}`],
      CORRECTION
    )
    await expect(page.getByLabel('Subject')).toHaveValue(expected.subject)
    await expect(page.getByLabel('Letter')).toHaveValue(expected.body)
    const letter = await page.getByLabel('Letter').inputValue()
    expect(letter).toContain(`misleading:\n\n${CORRECTION}\n\nUnder Australian Privacy Principle 13.2`)
    expect(letter).toContain(`\nAddress: ${ADDRESS_LINE}\n`)
    // The address was ticked; the phone, the old email and the former name were not.
    for (const undisclosed of ['491 570 156', PERSONA.oldEmail, 'Ashgrove']) expect(letter).not.toContain(undisclosed)

    // The request records which details it discloses, and still does after a reload.
    const disclosed = `Name:${FULL_NAME}Email:${PERSONA.email}Address:${ADDRESS_LINE}`
    await expect(page.getByTestId('disclosed-details')).toHaveText(disclosed)
    await page.reload()
    await expect(page.getByTestId('disclosed-details')).toHaveText(disclosed)
    await expect(page.getByLabel('Letter')).toHaveValue(expected.body)
    await expect(page.getByTestId('recipient-email')).toHaveText(FIXTURE_BROKER.email)
    await expect(page.getByTestId('wording-notice')).toContainText(CHECKED_NOTICE)
    expect(await page.getByRole('main').innerText()).not.toMatch(/delet|eras/i)

    expect(query(session.dbFile(), 'SELECT kind, legal_basis, channel, template_id, template_version FROM requests')).toEqual([
      { kind: 'correction', legal_basis: 'APP 13', channel: 'email', template_id: 'au-app13', template_version: 1 },
    ])
    // What it discloses is stored sealed, with the letter: not readable in the file.
    const bytes = readFileSync(session.dbFile())
    for (const secret of ['Banksia', CORRECTION, 'street number']) expect(bytes.includes(secret), secret).toBe(false)

    await page.screenshot({ path: evidence('B-R3b-correction-letter.png'), fullPage: true })
    writeFileSync(evidence('B-R3-letter-as-shown.txt'), `Subject: ${expected.subject}\n\n${letter}\n`)
    writeFileSync(
      evidence('B-R3-correction.log'),
      [
        `Broker: ${FIXTURE_BROKER.name}, the made-up entry of test-fixtures/registry. (A correction to a shipped entry, ${THRYV}, is checked with the registry as shipped: B-R3-shipped-correction.log.)`,
        `Request ${ref} at ${new URL(url).pathname}: kind correction, APP 13, template au-app13 version 1, by email.`,
        'The letter equals the brief\'s APP 13 wording around the correction text, with the ticked address in the list of details.',
        `"Details this request discloses" shows the name, the contact email and the address, before and after a reload: ${disclosed}`,
        'The database file holds neither the address nor the correction text in readable form.',
        '',
      ].join('\n')
    )
  })

  test('a letter for the post goes to the address in the registry, in any country, and offers no mail buttons', async () => {
    await prepareRequest(page, FIXTURE_BROKER.name, { kind: /^Give access/, channel: /^By post/ })
    await expect(page.getByTestId('postal-address')).toHaveText(
      `${FIXTURE_BROKER.legalName}\n1 Example Road\nLondon EC1A 1AA\nUnited Kingdom`,
      { useInnerText: true }
    )
    await expect(page.getByLabel('Letter')).toHaveValue(
      new RegExp(`Privacy Officer\\n${FIXTURE_BROKER.legalName}\\n1 Example Road\\nLondon EC1A 1AA\\nUnited Kingdom\\n\\nDear`)
    )
    await expect(page.getByTestId('recipient-email')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Copy letter' })).toBeVisible()
    await expect(page.getByText('Open in mail app')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Download .eml' })).toHaveCount(0)
    await page.screenshot({ path: evidence('B-extra-post-letter-overseas-address.png'), fullPage: true })
  })

  test('a web form whose fields are not recorded shows the link and the chosen details to copy, and says so', async () => {
    await prepareRequest(page, FIXTURE_BROKER.name, {
      kind: /^Stop direct marketing/,
      channel: /^Through the broker/,
      disclose: [MOBILE_INTERNATIONAL],
    })
    await draftReady(page)

    await expect(page.getByTestId('no-submit-notice')).toContainText('This app does not submit anything.')
    await expect(page.getByTestId('form-link')).toHaveAttribute('href', FIXTURE_BROKER.formUrl)
    await expect(page.getByTestId('form-link')).toHaveAttribute('rel', 'noreferrer noopener')
    await expect(page.getByTestId('fields-not-recorded')).toContainText('The fields of this form have not been recorded')
    await expect(page.getByTestId('form-field')).toHaveCount(0)

    const details = page.getByTestId('chosen-details').getByRole('listitem')
    await expect(details).toHaveCount(4)
    const expected: Array<[string, string]> = [
      ['First name', PERSONA.firstName],
      ['Last name', PERSONA.lastName],
      ['Email', PERSONA.email],
      ['Phone', MOBILE_INTERNATIONAL],
    ]
    for (const [index, [label, value]] of expected.entries()) {
      await expect(details.nth(index)).toContainText(`${label}:`)
      await expect(details.nth(index).getByTestId('detail-value')).toHaveText(value)
      await details.nth(index).getByRole('button', { name: `Copy ${label}` }).click()
      expect(await page.evaluate(() => navigator.clipboard.readText()), label).toBe(value)
    }
    // The address was not ticked, so it is nowhere on the page.
    expect(await page.getByRole('main').innerText()).not.toContain('Banksia')
    await page.screenshot({ path: evidence('B-extra-web-form-fields-not-recorded.png'), fullPage: true })

    await page.getByRole('button', { name: 'I’ve submitted it' }).click()
    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(page.getByTestId('request-row').filter({ hasText: 'Web form' }).getByTestId('request-state')).toHaveText('Sent')
  })

  test('nothing in these checks left the app either', async () => {
    expect(session.outside).toEqual([])
  })
})
