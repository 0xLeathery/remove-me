import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import { closeDb, getDb } from '@/lib/db'
import { PERSONA, vault } from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails } from '@/lib/db/repositories/identifiers'
import { getFirstProfile } from '@/lib/db/repositories/profiles'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { jar, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import { createProfileAction } from '../actions'

let data: TestDataDir

/** What the wizard sends: every value as typed. */
const entries = {
  name: { firstName: PERSONA.firstName, middleName: '', lastName: PERSONA.lastName },
  formerNames: [{ name: PERSONA.formerName }],
  place: { country: 'AU', region: 'QLD' },
  addresses: [{ ...PERSONA.address, line2: '' }],
  phones: [{ number: PERSONA.mobile }],
  emails: [
    { address: PERSONA.email, isContact: true },
    { address: PERSONA.oldEmail, isContact: false },
  ],
}

beforeEach(async () => {
  data = useTestDataDir('onboarding')
  const { sessionToken } = await createVault('correct horse battery staple', {
    kdfParams: { N: 2 ** 14, r: 8, p: 1 },
  })
  jar.set(SESSION_COOKIE, sessionToken)
})

afterEach(() => {
  lockVault()
  closeDb()
  data.cleanup()
})

describe('createProfileAction', () => {
  it("saves the persona's whole profile in one go, with the mobile in E.164", async () => {
    expect(await createProfileAction(entries)).toEqual({ ok: true })

    const profile = await getFirstProfile(vault)
    expect(profile).toMatchObject({ firstName: 'Zebediah', lastName: 'Quartermaine', jurisdiction: 'AU-QLD' })
    const details = await listProfileDetails(vault, profile!.id)
    expect(details.phones.map((phone) => phone.value)).toEqual(['+61491570156'])
    expect(details.addresses.map((address) => address.value)).toEqual([
      '12 Banksia Street, Paddington QLD 4064, Australia',
    ])
    expect(details.formerNames.map((name) => name.value)).toEqual(['Zebediah Ashgrove'])
    expect(details.emails.map((email) => [email.value, email.isContactMailbox])).toEqual([
      ['zeb.quartermaine@example.test', true],
      ['zq.old@example.test', false],
    ])
  })

  it('rejects a five-digit Australian postcode and an invalid mobile, saying where, and saves nothing', async () => {
    const result = await createProfileAction({
      ...entries,
      addresses: [{ ...entries.addresses[0], postcode: '40644' }],
      phones: [{ number: '0491 570 15' }],
    })
    expect(result).toEqual({
      ok: false,
      error: 'Some entries need another look.',
      fieldErrors: {
        'addresses.0.postcode': 'An Australian postcode has four digits',
        'phones.0.number':
          'Enter a valid phone number. For a number outside Australia, start with + and the country code',
      },
    })
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(0)
    expect(getDb().all('SELECT id FROM identifiers')).toHaveLength(0)
  })

  it('rejects anything that is not the wizard\'s shape', async () => {
    for (const bad of [undefined, null, 'text', 42, [], {}, { ...entries, place: 'AU' }]) {
      expect((await createProfileAction(bad)).ok, JSON.stringify(bad)).toBe(false)
    }
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(0)
  })

  it('does nothing for a caller with no session', async () => {
    jar.clear()
    expect(await createProfileAction(entries)).toMatchObject({ ok: false, error: expect.stringMatching(/locked/i) })
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(0)
  })

  it('refuses when a profile already exists, and leaves it as it was', async () => {
    expect(await createProfileAction(entries)).toEqual({ ok: true })
    const second = await createProfileAction({ ...entries, name: { ...entries.name, firstName: 'Zeb' } })
    expect(second).toEqual({ ok: false, error: 'A profile already exists. Change it on the Profile page.' })
    expect(await getFirstProfile(vault)).toMatchObject({ firstName: 'Zebediah' })
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(1)
  })

  it('creates one profile when the wizard is finished twice at the same moment', async () => {
    const results = await Promise.all([createProfileAction(entries), createProfileAction(entries)])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(1)
    expect(getDb().all('SELECT id FROM identifiers')).toHaveLength(5)
  })
})
