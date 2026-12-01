import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import { closeDb } from '@/lib/db'
import { addDays, formatLongDate, todayIso } from '@/lib/dates'
import { FULL_PROFILE, PERSONA, vault } from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails, type ProfileDetails } from '@/lib/db/repositories/identifiers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { getRequest, listRequestSummaries } from '@/lib/db/repositories/requests'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { form as pageForm, jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { FIXTURE_BROKER, useFixtureRegistry, type FixtureRegistry } from '@/test-support/registry'
import { prepareRequestAction } from '../actions'

let data: TestDataDir
let fixture: FixtureRegistry
let details: ProfileDetails

const TODAY = todayIso()

beforeEach(async () => {
  data = useTestDataDir('prepare-action')
  fixture = useFixtureRegistry()
  const { sessionToken } = await createVault('correct horse battery staple', {
    kdfParams: { N: 2 ** 14, r: 8, p: 1 },
  })
  jar.set(SESSION_COOKIE, sessionToken)
  const profile = await createProfile(vault, FULL_PROFILE)
  details = await listProfileDetails(vault, profile.id)
})

afterEach(() => {
  fixture.cleanup()
  lockVault()
  closeDb()
  data.cleanup()
})

/** The form as the browser posts it, from a page rendered just now. A field may appear more than once. */
function posted(fields: Record<string, string | string[]>): FormData {
  const form = pageForm({})
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) form.append(name, item)
  }
  return form
}

const equifax = (fields: Record<string, string | string[]> = {}) =>
  posted({ slug: 'equifax-marketing-au', kind: 'stop_marketing', channel: 'email', today: TODAY, ...fields })

/** Runs the action and returns the request it opened. */
async function opened(form: FormData) {
  let redirect = ''
  try {
    const state = await prepareRequestAction({}, form)
    throw new Error(`No redirect: ${state.error}`)
  } catch (error) {
    redirect = (error as Error).message
  }
  const match = /^REDIRECT:\/requests\/([0-9a-f-]{36})$/.exec(redirect)
  if (!match) throw new Error(redirect)
  const request = await getRequest(vault, match[1])
  if (!request) throw new Error('The request was not stored')
  return request
}

describe('prepareRequestAction', () => {
  it('prepares the chosen kind by the chosen channel and opens it', async () => {
    const request = await opened(equifax({ kind: 'access', channel: 'post' }))
    expect(request).toMatchObject({ kind: 'access', channel: 'post', templateId: 'au-app12', status: 'draft' })
    expect(request.letter.recipient.postalAddress).toContain('GPO Box 13294')
  })

  it('discloses the ticked details and nothing else', async () => {
    const request = await opened(equifax({ identifier: [details.addresses[0].id, details.formerNames[0].id] }))
    expect(request.letter.body).toContain(`Former name: ${PERSONA.formerName}\n`)
    expect(request.letter.body).toContain('Address: 12 Banksia Street, Paddington QLD 4064, Australia\n')
    expect(request.letter.body).not.toContain(PERSONA.oldEmail)
    expect(request.letter.body).not.toContain('Phone')
    expect(request.letter.identifierIds).toEqual([
      details.emails[0].id,
      details.formerNames[0].id,
      details.addresses[0].id,
    ])
  })

  it("dates the letter with the browser's own date when it is within a day of the server's", async () => {
    const tomorrow = addDays(TODAY, 1)
    const request = await opened(equifax({ today: tomorrow }))
    expect(request.letter.body.startsWith(`${formatLongDate(tomorrow)}\n`)).toBe(true)
  })

  it("refuses a date more than a day from the server's, or none", async () => {
    for (const today of [addDays(TODAY, 2), addDays(TODAY, -2), '2020-01-01', 'yesterday', '']) {
      const state = await prepareRequestAction({}, equifax({ today }))
      expect(state.error, today).toMatch(/date on this device/i)
    }
    const form = equifax()
    form.delete('today')
    expect((await prepareRequestAction({}, form)).error).toMatch(/date on this device/i)
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('passes the correction text into the letter', async () => {
    const request = await opened(
      posted({
        slug: FIXTURE_BROKER.slug,
        kind: 'correction',
        channel: 'email',
        correction: 'My street number is 12, not 21.',
        today: TODAY,
      })
    )
    expect(request.letter.body).toContain('misleading:\n\nMy street number is 12, not 21.\n\nUnder')
  })

  it('opens the same draft when the same broker and kind are prepared again', async () => {
    const first = await opened(equifax())
    const second = await opened(equifax({ channel: 'post', identifier: [details.phones[0].id] }))
    expect(second.id).toBe(first.id)
    expect(listRequestSummaries(vault)).toHaveLength(1)
  })

  it('says why when nothing can be prepared, and never calls it a deletion', async () => {
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{ slug: 'nobody' }, /not in the registry/i],
      [{ slug: 'us-epsilon' }, /not been checked/i],
      [{ kind: 'correction', correction: 'Something' }, /does not take that kind/i],
      [{ kind: 'erase' }, /does not take that kind/i],
      [{ channel: 'web_form' }, /cannot be sent that way/i],
      [{ channel: '' }, /choose how/i],
      [{ slug: FIXTURE_BROKER.slug, kind: 'correction', correction: '   ' }, /what is wrong/i],
      [{ slug: FIXTURE_BROKER.slug, kind: 'correction', correction: 'x'.repeat(4001) }, /4,000/],
    ]
    for (const [fields, message] of cases) {
      const state = await prepareRequestAction({}, equifax(fields))
      expect(state.error, JSON.stringify(fields)).toMatch(message)
      expect(state.error).not.toMatch(/delet|eras/i)
    }
    expect(listRequestSummaries(vault)).toHaveLength(0)
  })

  it('ignores a file sent where text belongs', async () => {
    const form = equifax()
    form.set('slug', new Blob(['equifax-marketing-au']))
    expect((await prepareRequestAction({}, form)).error).toMatch(/not in the registry/i)
  })
})
