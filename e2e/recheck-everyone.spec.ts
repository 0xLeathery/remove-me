/**
 * M4, A4 items 5 and 9, in the browser:
 *
 * - A "check again" reminder on the dashboard's "Everyone": each person's
 *   reminder is listed under their first name, is not answered from there,
 *   and leads to the request as its own person (not tested in a browser
 *   before M4).
 * - A new request made from a reminder says so when it gives another
 *   contact email than the old request gave.
 * - A new draft that is then discarded is no longer named on the old
 *   request's timeline.
 *
 * Two made-up people. Nothing is sent to anyone: the tests only record that
 * a request was sent and answered. Nothing here contacts any other site.
 */
import { writeFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M4_EVIDENCE_DIR, PERSONA, SECOND_PERSONA, m4Evidence, startApp, type AppServer } from './support/app'
import {
  REQUEST_URL,
  activePerson,
  addPerson,
  completeOnboarding,
  day,
  long,
  recordReply,
  sendRequest,
  setUpVault,
  switchPerson,
  type SentRequest,
} from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const ZEB = PERSONA.firstName
const MARI = SECOND_PERSONA.firstName
const EQUIFAX = 'Equifax Australia Marketing Services'
const QUANTIUM = 'Quantium'
const NEW_EMAIL = 'zq.new@example.test'

let app: AppServer
let context: BrowserContext
let page: Page
const outside: string[] = []
const lines: string[] = []
let his: SentRequest
let hers: SentRequest

const attentionRow = (ref: string) => page.locator(`[data-testid="attention-row"][data-ref="${ref}"]`)
const timelineLabels = () => page.getByTestId('timeline-label')

/** Records a request as sent 200 days ago and as done `doneDaysAgo` days ago. */
async function doneRequest(broker: string, doneDaysAgo: number): Promise<SentRequest> {
  const request = await sendRequest(page, broker, {}, 200)
  await page.goto(request.url)
  await recordReply(page, 'They say it is done', { daysAgo: doneDaysAgo })
  await expect(page.getByTestId('request-status')).toHaveText('Completed')
  return request
}

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'recheck-everyone', evidenceDir: M4_EVIDENCE_DIR })
  context = await browser.newContext()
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

test('a check-again reminder of each person is on “Everyone” under their name, and leads to the request as that person', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'full')
  his = await doneRequest(EQUIFAX, 181)
  await addPerson(page, SECOND_PERSONA, 'full')
  hers = await doneRequest(QUANTIUM, 181)

  // Marigold is active. "Everyone" lists both reminders, each under its person's first name.
  await page.goto('/dashboard/everyone')
  await expect(activePerson(page)).toHaveText(MARI)
  await expect(page.getByTestId('attention-row')).toHaveCount(2)
  for (const [request, who, broker] of [
    [his, ZEB, EQUIFAX],
    [hers, MARI, QUANTIUM],
  ] as const) {
    const row = attentionRow(request.ref)
    await expect(row).toHaveAttribute('data-reason', 'recheck')
    await expect(row.getByTestId('attention-person')).toHaveText(who)
    await expect(row.getByTestId('attention-why')).toHaveText(`Check ${broker} again: they said it was done on ${long(day(-181))}`)
    // Not answered from here: the row leads to the request, where the two answers are.
    await expect(row.getByRole('button', { name: /^(Prepare a new request|Not needed)/ })).toHaveCount(0)
    await expect(row.getByRole('button', { name: `See the request: ${broker}, ${request.ref}, of ${who}` })).toBeVisible()
  }
  // A done request whose reminder is due still counts as finished.
  await expect(page.getByTestId('count-finished')).toHaveText('2')
  await expect(page.getByTestId('count-needs-you')).toHaveText('0')
  await expect(page.getByTestId('recheck-note')).toContainText('That time is this app’s own choice, not a period set by law.')
  await page.screenshot({ path: m4Evidence('A4-9a-reminders-on-everyone.png'), fullPage: true })

  // His row, while she is active: the app switches to him and opens his request, with the reminder's two answers.
  await attentionRow(his.ref).getByRole('button', { name: /^See the request/ }).click()
  await expect(page).toHaveURL(his.url)
  await expect(activePerson(page)).toHaveText(ZEB)
  const offer = page.getByTestId('recheck-offer')
  await expect(offer.getByRole('button', { name: /^Prepare a new request/ })).toBeVisible()
  await expect(offer.getByRole('button', { name: /^Not needed/ })).toBeVisible()
  await page.screenshot({ path: m4Evidence('A4-9b-everyone-row-opens-the-request-as-its-person.png'), fullPage: true })

  lines.push(
    `${his.ref} (${ZEB}, ${EQUIFAX}) and ${hers.ref} (${MARI}, ${QUANTIUM}) were each recorded as done 181 days ago.`,
    `"Everyone", with ${MARI} active: two rows "Check <broker> again: they said it was done on ${long(day(-181))}", each under its person's first name; 2 finished, 0 needing someone; no "Prepare a new request" or "Not needed" on the rows.`,
    `"See the request" on ${ZEB}'s row switched to ${ZEB} and opened ${his.ref}, where both answers are offered.`
  )
})

test('a new request from a reminder says that its contact email is not the one the old request gave; a discarded new draft is not named on the old timeline', async () => {
  // Zebediah has another mailbox now: the contact email on his profile is changed.
  await page.goto('/profile')
  const emails = page.getByRole('region', { name: 'Email addresses', exact: true })
  await emails.getByRole('button', { name: 'Edit email addresses' }).click()
  await emails.getByRole('group', { name: 'Email 1' }).getByLabel('Email address').fill(NEW_EMAIL)
  await emails.getByRole('button', { name: 'Save email addresses' }).click()
  await expect(emails.getByRole('listitem').filter({ hasText: 'Brokers reply to this address' })).toContainText(NEW_EMAIL)

  // "Prepare a new request" from his reminder.
  await page.goto(his.url)
  await page.getByTestId('recheck-offer').getByRole('button', { name: /^Prepare a new request/ }).click()
  // The new draft's own page, not the old request's (whose address has the same form).
  await page.waitForURL((url) => REQUEST_URL.test(url.href) && url.href !== his.url)
  const freshUrl = page.url()
  const freshRef = (await page.getByTestId('request-ref').innerText()).trim()
  await expect(page.getByTestId('request-status')).toHaveText('Draft')

  // The draft says which request it follows, and that it gives another contact email than that one did.
  await expect(page.getByTestId('request-follows')).toContainText(
    `You prepared this request to check ${EQUIFAX} again, after request ${his.ref}, which they said was done.`
  )
  await expect(page.getByTestId('request-follows-email')).toHaveText(
    `It gives the contact email you have now, ${NEW_EMAIL}. The earlier request gave ${PERSONA.email}, so ${EQUIFAX} will see another address than before, and their reply will come to the one you have now.`
  )
  await expect(page.getByRole('textbox', { name: 'Letter' })).toHaveValue(new RegExp(NEW_EMAIL.replaceAll('.', '\\.')))
  await page.screenshot({ path: m4Evidence('A4-5a-new-request-says-the-contact-email-differs.png'), fullPage: true })

  // The old request's timeline names the new one while it exists.
  await page.goto(his.url)
  await expect(timelineLabels().last()).toHaveText(`You prepared a new request to check again: ${freshRef}`)

  // The new draft is discarded.
  await page.goto(freshUrl)
  await expect(page.getByRole('button', { name: 'Discard draft' })).toBeEnabled()
  await page.getByRole('button', { name: 'Discard draft' }).click()
  await page.getByRole('button', { name: 'Yes, discard it' }).click()
  await expect(page).toHaveURL(/\/requests$/)
  expect((await page.goto(freshUrl))?.status()).toBe(404)

  // The old timeline no longer names it, or says that there is a new request.
  await page.goto(his.url)
  await expect(timelineLabels()).toHaveText([
    'You prepared this request',
    'You sent the letter',
    'They said it is done',
    'You answered the reminder to check this broker again',
  ])
  await expect(page.getByRole('main')).not.toContainText(freshRef)
  await expect(page.getByTestId('recheck-offer')).toHaveCount(0)
  await page.screenshot({ path: m4Evidence('A4-5b-old-timeline-after-the-new-draft-was-discarded.png'), fullPage: true })

  // Marigold's contact email is the one her old request gave: her new request says nothing about it.
  await switchPerson(page, MARI)
  await page.goto(hers.url)
  await page.getByTestId('recheck-offer').getByRole('button', { name: /^Prepare a new request/ }).click()
  await page.waitForURL((url) => REQUEST_URL.test(url.href) && url.href !== hers.url)
  await expect(page.getByTestId('request-follows')).toHaveText(
    `You prepared this request to check ${QUANTIUM} again, after request ${hers.ref}, which they said was done.`
  )
  await expect(page.getByTestId('request-follows-email')).toHaveCount(0)

  expect(outside).toEqual([])
  lines.push(
    `${ZEB}'s contact email was changed on his profile to ${NEW_EMAIL}. "Prepare a new request" on ${his.ref} made the draft ${freshRef}, whose page says: "It gives the contact email you have now, ${NEW_EMAIL}. The earlier request gave ${PERSONA.email}, so ${EQUIFAX} will see another address than before, and their reply will come to the one you have now."`,
    `Timeline of ${his.ref} while ${freshRef} existed: "You prepared a new request to check again: ${freshRef}". After ${freshRef} was discarded: "You answered the reminder to check this broker again"; ${freshRef} is nowhere on the page.`,
    `${MARI}'s new request from her reminder, with her contact email unchanged, says nothing about the email.`
  )
  writeFileSync(m4Evidence('A4-5-and-9-reminders.log'), [...lines, ''].join('\n'))
})
