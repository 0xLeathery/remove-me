/**
 * M4 runtime checklist, A-R5: from a tab that has not noticed a switch, an
 * in-app link never shows one person's content under another's name.
 *
 * The app's frame (the header that names the person) is not rendered again
 * when a link inside the app is followed; only the page is. A tab that was
 * left showing Zebediah, while the session moved on to Marigold in another
 * tab, used to show Marigold's page under a header that still said
 * "Zebediah" until its next status check. Now the page compares the mark
 * it was rendered with against the frame's, shows nothing when they
 * differ, and reads the whole document again.
 *
 * The tab is watched from inside while this happens: at no moment may the
 * header's name and another person's content be visible together.
 *
 * Two made-up people. Nothing here contacts any other site.
 */
import { writeFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BASE_URL, M4_EVIDENCE_DIR, PERSONA, SECOND_PERSONA, m4Evidence, startApp, type AppServer } from './support/app'
import { activePerson, addPerson, completeOnboarding, setUpVault, switchPerson } from './support/flows'

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const ZEB = PERSONA.firstName
const MARI = SECOND_PERSONA.firstName

let app: AppServer
let context: BrowserContext
let page: Page
const outside: string[] = []

test.beforeAll(async ({ browser }) => {
  app = await startApp({ label: 'stale-header', evidenceDir: M4_EVIDENCE_DIR })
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

/**
 * Keeps a tab from noticing that the session has switched person: every
 * status check it makes from now on gets the answer its first one got.
 */
async function holdAsItIs(target: Page): Promise<void> {
  const body = await (await target.request.get('/vault/status')).text()
  await target.route('**/vault/status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }))
}

interface Seen {
  /** The first name in the header. */
  header: string
  /** The person mark a form of the page carries: whose page the server rendered. */
  mark: string
  path: string
}

/**
 * Watches a tab from inside, across reloads. Every change to the document
 * is looked at, and reported:
 *
 * - each pairing of the name in the header with the person mark that a
 *   form on the page carries (the mark says whose page the server
 *   rendered; the test knows whose each mark is);
 * - each moment at which text that is only ever on one person's pages can
 *   be seen under the other person's name.
 *
 * @param foreign for each first name, text that must never be seen under it
 */
async function watch(target: Page, foreign: Record<string, string[]>): Promise<{ seen: Seen[]; mixes: string[] }> {
  const seen: Seen[] = []
  const mixes: string[] = []
  await target.exposeFunction('reportSeen', (one: Seen) => {
    if (!seen.some((other) => other.header === one.header && other.mark === one.mark)) seen.push(one)
  })
  await target.exposeFunction('reportMix', (mix: string) => {
    if (!mixes.includes(mix)) mixes.push(mix)
  })
  await target.addInitScript((others) => {
    const report = window as unknown as { reportSeen(one: Seen): void; reportMix(mix: string): void }
    const look = () => {
      const header = document.querySelector('[data-testid="active-person"]')?.textContent?.trim()
      const main = document.querySelector('main')
      if (!header || !main) return
      for (const field of main.querySelectorAll<HTMLInputElement>('input[type="hidden"][name="person"]')) {
        report.reportSeen({ header, mark: field.value, path: location.pathname })
      }
      // `innerText` is what is rendered: a page the app has hidden reads as empty.
      const text = main.innerText
      for (const other of others[header] ?? []) {
        if (text.includes(other)) report.reportMix(`header "${header}", page shows "${other}" at ${location.pathname}`)
      }
    }
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true })
    const everyFrame = () => {
      look()
      requestAnimationFrame(everyFrame)
    }
    requestAnimationFrame(everyFrame)
  }, foreign)
  return { seen, mixes }
}

/** The session's person mark as it is now. */
async function currentMark(): Promise<string> {
  return JSON.parse(await (await page.request.get('/vault/status')).text()).person
}

test('A-R5: a tab that has not noticed a switch follows in-app links without ever showing one person’s content under the other’s name', async () => {
  await setUpVault(page)
  await completeOnboarding(page, 'full')
  await addPerson(page, SECOND_PERSONA, 'full')
  await switchPerson(page, ZEB)

  const stale = await context.newPage()
  // Text that is only on his pages, and only on hers (Settings names everyone, and says who is shown).
  const { seen, mixes } = await watch(stale, {
    [ZEB]: [SECOND_PERSONA.email, SECOND_PERSONA.address.line1, `${MARI} (shown now)`],
    [MARI]: [PERSONA.email, PERSONA.address.line1, `${ZEB} (shown now)`],
  })
  let documents = 0
  stale.on('load', () => (documents += 1))
  /** Whose each person mark is, as the server has it. */
  const owner = new Map<string, string>([[await currentMark(), ZEB]])
  const lines: string[] = []

  const links: [string, RegExp, string][] = [
    ['Profile', /\/profile$/, 'their name, addresses and email addresses'],
    ['Other actions', /\/other-actions$/, 'their one-off actions'],
    ['Settings', /\/settings$/, 'the people in the vault, and who is shown now'],
    ['Dashboard', /\/dashboard$/, 'their requests'],
  ]

  let shown: string = ZEB
  for (const [link, url, what] of links) {
    const other = shown === ZEB ? MARI : ZEB
    // The tab shows one person and is held in that moment.
    await stale.goto('/dashboard')
    await expect(activePerson(stale)).toHaveText(shown)
    await holdAsItIs(stale)
    const loadedBefore = documents

    // In the other tab the session moves on to the other person.
    await page.goto('/dashboard')
    await switchPerson(page, other)
    owner.set(await currentMark(), other)

    // The held tab follows a link of the app's own navigation.
    await stale.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: link, exact: true }).click()
    // The link is followed; from here on the tab's checks get true answers again
    // (a check held at the old answer would make the new document read itself again, for ever).
    await stale.unroute('**/vault/status')
    await expect(stale).toHaveURL(url)
    // It ends on the other person's page, under the other person's name, by reading the document again.
    await expect(activePerson(stale)).toHaveText(other)
    await expect.poll(() => documents).toBeGreaterThan(loadedBefore)
    if (link === 'Profile') {
      await expect(stale.getByRole('main')).toContainText(other === MARI ? SECOND_PERSONA.email : PERSONA.email)
      await stale.screenshot({ path: m4Evidence('A-R5-held-tab-after-following-a-link.png'), fullPage: true })
    }

    // Never one person's content under the other's name: by what could be read on the page,
    // and by whose page each form on it said it was.
    expect(mixes, `after following “${link}”`).toEqual([])
    for (const one of seen) expect(owner.get(one.mark), `${one.path} under “${one.header}”`).toBe(one.header)
    lines.push(
      `A tab showing ${shown}, held so that it does not notice; the session switched to ${other} in another tab; the held tab followed “${link}” (${what}): it read the document again and showed ${other}'s page under “${other}”.`
    )
    shown = other
  }
  // The profile and other-actions pages carry forms, so the marks were really looked at.
  expect(seen.length).toBeGreaterThanOrEqual(2)
  lines.push(
    `Pairings of the header's name with the person a page's forms were rendered for, seen at any moment in the held tab: ${seen.map((one) => `“${one.header}” over a page of ${owner.get(one.mark)} (${one.path})`).join('; ')}.`,
    `Moments at which text of one person could be read under the other's name: ${mixes.length}.`
  )

  // The watching itself works: the same look reports a page that really is mixed.
  await stale.goto('/profile')
  await expect(stale.getByRole('main')).toContainText(shown === ZEB ? PERSONA.email : SECOND_PERSONA.email)
  await stale.evaluate((name) => {
    const header = document.querySelector('[data-testid="active-person"]')
    if (header) header.textContent = name
  }, shown === ZEB ? MARI : ZEB)
  await expect.poll(() => mixes.length).toBeGreaterThan(0)
  expect(seen.some((one) => owner.get(one.mark) !== one.header)).toBe(true)
  lines.push('(The watch reports a mix when one is planted by hand, so an empty report above means there was none.)')

  expect(outside).toEqual([])
  writeFileSync(m4Evidence('A-R5-in-app-link-from-a-held-tab.log'), [...lines, ''].join('\n'))
  await stale.close()
})
