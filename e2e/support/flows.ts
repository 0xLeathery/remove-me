/**
 * Steps several spec files share: creating the vault and going through the
 * onboarding wizard. Only the fake persona is typed in.
 */
import { expect, type Page } from '@playwright/test'
import { PASSPHRASE, PERSONA } from './app'

/**
 * Creates the vault on `/setup`, confirms the recovery key and continues.
 * A new vault has no profile, so the app lands on the onboarding wizard.
 *
 * @returns the recovery key shown
 */
export async function setUpVault(page: Page): Promise<string> {
  await page.goto('/setup')
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await page.getByLabel('Type it again').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Create vault' }).click()
  const key = page.getByTestId('recovery-key')
  await expect(key).toBeVisible()
  const recoveryKey = (await key.textContent())?.trim() ?? ''

  await expect(async () => {
    await page.getByLabel('I have saved my recovery key').check({ timeout: 2000 })
    await page.getByRole('button', { name: 'Continue' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/onboarding$/, { timeout: 5000 })
  }).toPass()
  return recoveryKey
}

/** Presses Next and waits for the step named `heading`. */
export async function nextStep(page: Page, heading: string): Promise<void> {
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
}

/**
 * Goes through the onboarding wizard from its first step and saves.
 *
 * - `minimal`: the persona's name, Queensland and the contact email only
 *   (what a profile held before the wizard existed).
 * - `full`: also the former name, the address, the mobile and the old email.
 *
 * Ends on the dashboard.
 */
export async function completeOnboarding(page: Page, detail: 'minimal' | 'full' = 'minimal'): Promise<void> {
  await expect(page).toHaveURL(/\/onboarding$/)
  await expect(page.getByRole('heading', { name: 'Your name', exact: true })).toBeVisible()
  await page.getByLabel('First name').fill(PERSONA.firstName)
  await page.getByLabel('Last name').fill(PERSONA.lastName)
  if (detail === 'full') {
    await page.getByRole('button', { name: /Add a former name/ }).click()
    await page.getByRole('group', { name: 'Former name 1' }).getByLabel('Full name').fill(PERSONA.formerName)
  }
  await nextStep(page, 'Where you live')

  await page.getByLabel('State or territory').selectOption({ label: PERSONA.state })
  await nextStep(page, 'Addresses')

  if (detail === 'full') {
    await page.getByRole('button', { name: /Add an address/ }).click()
    const address = page.getByRole('group', { name: 'Address 1' })
    await address.getByLabel('Street address').fill(PERSONA.address.line1)
    await address.getByLabel('Suburb, town or city').fill(PERSONA.address.locality)
    await address.getByLabel('State or territory').selectOption(PERSONA.address.region)
    await address.getByLabel('Postcode').fill(PERSONA.address.postcode)
  }
  await nextStep(page, 'Phone numbers')

  if (detail === 'full') {
    await page.getByRole('button', { name: /Add a phone number/ }).click()
    await page.getByRole('group', { name: 'Phone 1' }).getByLabel('Phone number').fill(PERSONA.mobile)
  }
  await nextStep(page, 'Email addresses')

  await page.getByRole('group', { name: 'Email 1' }).getByLabel('Email address').fill(PERSONA.email)
  if (detail === 'full') {
    await page.getByRole('button', { name: /Add an email address/ }).click()
    await page.getByRole('group', { name: 'Email 2' }).getByLabel('Email address').fill(PERSONA.oldEmail)
  }
  await nextStep(page, 'Review and save')

  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
}

export const REQUEST_URL = /\/requests\/[0-9a-f-]{36}$/

export interface PrepareChoices {
  /** The start of the kind's label, for example `Give access`. Default: the first kind offered. */
  kind?: string | RegExp
  /** The start of the channel's label, for example `By post`. Default: the first channel offered. */
  channel?: string | RegExp
  /** Details to tick, by the text shown beside the box (an address line, an email address). */
  disclose?: string[]
  /** For a correction: what is wrong and what it should say. */
  correction?: string
}

/**
 * Opens the short form before a request ("Prepare request" on the Brokers
 * page) for one broker, and waits until it can be used.
 */
export async function openPrepareForm(page: Page, brokerName: string): Promise<void> {
  await page.goto('/brokers')
  await page.getByRole('link', { name: `Prepare request for ${brokerName}` }).click()
  await expect(page.getByRole('heading', { name: `Prepare a request to ${brokerName}` })).toBeVisible()
  // The button is off until the page's scripts have loaded.
  await expect(page.getByRole('button', { name: /^(Prepare request|Open the draft)$/ })).toBeEnabled()
}

/**
 * Prepares a request through the form and waits for its page.
 *
 * @returns the address of the request's page
 */
export async function prepareRequest(page: Page, brokerName: string, choices: PrepareChoices = {}): Promise<string> {
  await openPrepareForm(page, brokerName)
  if (choices.kind) await page.getByRole('radio', { name: choices.kind }).check()
  if (choices.channel) await page.getByRole('radio', { name: choices.channel }).check()
  for (const detail of choices.disclose ?? []) {
    await page.getByRole('checkbox', { name: detail }).check()
  }
  if (choices.correction !== undefined) {
    await page.getByLabel('What is wrong, and what it should say').fill(choices.correction)
  }
  await page.getByRole('button', { name: /^(Prepare request|Open the draft)$/ }).click()
  await expect(page).toHaveURL(REQUEST_URL)
  return page.url()
}

/** A local calendar date `offset` days from today. */
export function day(offset: number): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
}

/** `2026-12-01`, as a date box takes it. */
export function iso(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** `1 December 2026`, as the app writes a date. */
export function long(date: Date): string {
  return `${date.getDate()} ${date.toLocaleDateString('en-AU', { month: 'long' })} ${date.getFullYear()}`
}

export interface SentRequest {
  /** The address of the request's page. */
  url: string
  id: string
  ref: string
}

/**
 * Prepares a request and records it as sent (or, for a web form, as
 * submitted) `daysAgo` days ago. Nothing is sent to anyone: the test only
 * says it was. To make a request overdue, give 31 or more.
 *
 * Ends on the dashboard.
 */
export async function sendRequest(
  page: Page,
  brokerName: string,
  choices: PrepareChoices,
  daysAgo: number
): Promise<SentRequest> {
  const url = await prepareRequest(page, brokerName, choices)
  const ref = (await page.getByTestId('request-ref').innerText()).trim()
  // A letter is "sent", a broker's web form is "submitted": the page has one date box or the other.
  const date = page.getByLabel(/^Date (sent|submitted)$/)
  await expect(date).toBeVisible()
  const record = page.getByRole('button', { name: /^I’ve (sent|submitted) it$/ })
  await expect(async () => {
    await date.fill(iso(day(-daysAgo)), { timeout: 2000 })
    await record.click({ timeout: 2000 })
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 5000 })
  }).toPass()
  return { url, id: url.split('/').pop() ?? '', ref }
}

/**
 * On a sent request's page: records what happened ("They acknowledged it",
 * "They refused", ...) `daysAgo` days ago, with an optional note, and waits
 * for it to appear at the end of the timeline.
 */
export async function recordReply(
  page: Page,
  what: string,
  options: { daysAgo?: number; note?: string } = {}
): Promise<void> {
  const form = page.locator('form').filter({ has: page.getByText('Record what happened', { exact: true }) })
  const events = page.getByTestId('timeline-event')
  const before = await events.count()
  await expect(form.getByRole('button', { name: 'Record it' })).toBeEnabled()
  await form.getByRole('radio', { name: new RegExp(`^${what}`) }).check()
  await form.getByLabel('Date it happened').fill(iso(day(-(options.daysAgo ?? 0))))
  if (options.note !== undefined) await form.getByLabel('Note (optional)').fill(options.note)
  await form.getByRole('button', { name: 'Record it' }).click()
  await expect(events).toHaveCount(before + 1)
}

/**
 * On the page of a request that is overdue or was refused: prepares the
 * complaint to the organisation (with the person's reason, where the page
 * asks for one) and waits for the complaint's page.
 */
export async function prepareComplaint(page: Page, brokerName: string, reason?: string): Promise<void> {
  const button = page.getByRole('button', { name: `Prepare a complaint to ${brokerName}` })
  await expect(button).toBeEnabled()
  if (reason !== undefined) await page.getByLabel('Why their response does not resolve your request').fill(reason)
  await button.click()
  await expect(page).toHaveURL(/\/requests\/[0-9a-f-]{36}\/complaint$/)
  await expect(page.getByRole('heading', { name: `Complaint to ${brokerName}`, exact: true })).toBeVisible()
}

/**
 * On a complaint's page: records it as sent `daysAgo` days ago and waits
 * for the request's page. Nothing is sent to anyone.
 */
export async function sendComplaint(page: Page, daysAgo: number): Promise<void> {
  await expect(async () => {
    await page.getByLabel('Date sent').fill(iso(day(-daysAgo)), { timeout: 2000 })
    await page.getByRole('button', { name: 'I’ve sent the complaint' }).click({ timeout: 2000 })
    await expect(page).toHaveURL(REQUEST_URL, { timeout: 5000 })
  }).toPass()
}
