import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)

import { closeDb } from '@/lib/db'
import { FULL_PROFILE, MINIMAL_PROFILE, PERSONA, vault } from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails } from '@/lib/db/repositories/identifiers'
import { createProfile, getFirstProfile } from '@/lib/db/repositories/profiles'
import { SESSION_COOKIE } from '@/lib/vault'
import { createVault, lockVault } from '@/lib/vault/core'
import { jar, pageMark, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
import {
  saveAddressesAction,
  saveEmailsAction,
  saveFormerNamesAction,
  saveJurisdictionAction,
  saveNameAction,
  savePhonesAction,
} from '../actions'

let data: TestDataDir

beforeEach(async () => {
  data = useTestDataDir('profile-actions')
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

async function details() {
  const profile = await getFirstProfile(vault)
  return listProfileDetails(vault, profile!.id)
}

describe('profile section actions', () => {
  it('each refuses when there is no profile yet', async () => {
    const none = { ok: false, error: 'Set up your profile first.' }
    expect(await saveNameAction({ firstName: 'A', middleName: '', lastName: 'B' }, pageMark())).toEqual(none)
    expect(await saveJurisdictionAction({ country: 'AU', region: 'QLD' }, pageMark())).toEqual(none)
    expect(await saveAddressesAction([], pageMark())).toEqual(none)
    expect(await savePhonesAction([], pageMark())).toEqual(none)
    expect(await saveFormerNamesAction([], pageMark())).toEqual(none)
    expect(await saveEmailsAction([{ address: PERSONA.email, isContact: true }], pageMark())).toEqual(none)
  })

  it('saves the name', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await saveNameAction({ firstName: 'Zebediah', middleName: ' Orlando ', lastName: 'Quartermaine' }, pageMark())).toEqual({
      ok: true,
    })
    expect(await getFirstProfile(vault)).toMatchObject({ middleName: 'Orlando' })
    expect(revalidated).toContain('/profile')

    expect(await saveNameAction({ firstName: '', middleName: '', lastName: 'Quartermaine' }, pageMark())).toEqual({
      ok: false,
      error: 'Some entries need another look.',
      fieldErrors: { firstName: 'Enter your first name' },
    })
    expect(await getFirstProfile(vault)).toMatchObject({ firstName: 'Zebediah' })
  })

  it('saves the state or territory', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await saveJurisdictionAction({ country: 'AU', region: 'NSW' }, pageMark())).toEqual({ ok: true })
    expect(await getFirstProfile(vault)).toMatchObject({ jurisdiction: 'AU-NSW' })
    expect((await saveJurisdictionAction({ country: 'AU', region: 'XX' }, pageMark())).ok).toBe(false)
    expect(await getFirstProfile(vault)).toMatchObject({ jurisdiction: 'AU-NSW' })
  })

  it('adds a New Zealand address with a free-text region to an M1 profile', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(
      await saveAddressesAction([
        {
          label: 'previous',
          line1: '8 Kauri Road',
          line2: '',
          locality: 'Auckland',
          region: 'Tāmaki Makaurau',
          postcode: '1010',
          country: 'NZ',
        },
      ], pageMark())
    ).toEqual({ ok: true })
    expect((await details()).addresses.map((address) => address.value)).toEqual([
      '8 Kauri Road, Auckland Tāmaki Makaurau 1010, New Zealand',
    ])
  })

  it('edits an address in place and rejects a five-digit Australian postcode', async () => {
    await createProfile(vault, FULL_PROFILE)
    const [home] = (await details()).addresses

    expect(
      await saveAddressesAction([{ id: home.id, ...PERSONA.address, line2: '', line1: '14 Banksia Street' }], pageMark())
    ).toEqual({ ok: true })
    const [edited] = (await details()).addresses
    expect(edited).toMatchObject({ id: home.id, value: '14 Banksia Street, Paddington QLD 4064, Australia' })

    expect(
      await saveAddressesAction([{ id: home.id, ...PERSONA.address, line2: '', postcode: '40644' }], pageMark())
    ).toEqual({
      ok: false,
      error: 'Some entries need another look.',
      fieldErrors: { '0.postcode': 'An Australian postcode has four digits' },
    })
    expect((await details()).addresses).toEqual([edited])
  })

  it("stores a phone number in E.164, reading local numbers as numbers of the profile's country", async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await savePhonesAction([{ number: '0491 570 156' }], pageMark())).toEqual({ ok: true })
    expect((await details()).phones.map((phone) => phone.value)).toEqual(['+61491570156'])

    expect(await savePhonesAction([{ number: '0491 570 15' }], pageMark())).toMatchObject({
      ok: false,
      fieldErrors: { '0.number': expect.stringContaining('Enter a valid phone number') },
    })
    expect((await details()).phones).toHaveLength(1)
  })

  it('adds a former name', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await saveFormerNamesAction([{ name: 'Zebediah Ashgrove' }], pageMark())).toEqual({ ok: true })
    expect((await details()).formerNames.map((name) => name.value)).toEqual(['Zebediah Ashgrove'])
  })

  it('saves the email addresses and insists on one contact mailbox', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const [contact] = (await details()).emails

    expect(
      await saveEmailsAction([
        { id: contact.id, address: PERSONA.email, isContact: false },
        { address: PERSONA.oldEmail, isContact: true },
      ], pageMark())
    ).toEqual({ ok: true })
    expect((await details()).emails.map((email) => [email.value, email.isContactMailbox])).toEqual([
      ['zeb.quartermaine@example.test', false],
      ['zq.old@example.test', true],
    ])

    expect(await saveEmailsAction([{ address: PERSONA.email, isContact: false }], pageMark())).toEqual({
      ok: false,
      error: 'Some entries need another look.',
      fieldErrors: { '': 'Choose the address brokers should reply to' },
    })
    expect(await saveEmailsAction([], pageMark())).toMatchObject({ ok: false })
    expect((await details()).emails).toHaveLength(2)
  })

  it('rejects input that is not the form\'s shape without throwing', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    for (const bad of [undefined, null, 'text', 42, { length: 2 }]) {
      expect((await saveNameAction(bad, pageMark())).ok).toBe(false)
      expect((await saveAddressesAction(bad, pageMark())).ok).toBe(false)
      expect((await savePhonesAction(bad, pageMark())).ok).toBe(false)
      expect((await saveEmailsAction(bad, pageMark())).ok).toBe(false)
      expect((await saveFormerNamesAction(bad, pageMark())).ok).toBe(false)
      expect((await saveJurisdictionAction(bad, pageMark())).ok).toBe(false)
    }
  })
})
