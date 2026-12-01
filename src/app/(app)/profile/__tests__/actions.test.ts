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
import { jar, revalidated, useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'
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
    expect(await saveNameAction({ firstName: 'A', middleName: '', lastName: 'B' })).toEqual(none)
    expect(await saveJurisdictionAction({ country: 'AU', region: 'QLD' })).toEqual(none)
    expect(await saveAddressesAction([])).toEqual(none)
    expect(await savePhonesAction([])).toEqual(none)
    expect(await saveFormerNamesAction([])).toEqual(none)
    expect(await saveEmailsAction([{ address: PERSONA.email, isContact: true }])).toEqual(none)
  })

  it('saves the name', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await saveNameAction({ firstName: 'Zebediah', middleName: ' Orlando ', lastName: 'Quartermaine' })).toEqual({
      ok: true,
    })
    expect(await getFirstProfile(vault)).toMatchObject({ middleName: 'Orlando' })
    expect(revalidated).toContain('/profile')

    expect(await saveNameAction({ firstName: '', middleName: '', lastName: 'Quartermaine' })).toEqual({
      ok: false,
      error: 'Some entries need another look.',
      fieldErrors: { firstName: 'Enter your first name' },
    })
    expect(await getFirstProfile(vault)).toMatchObject({ firstName: 'Zebediah' })
  })

  it('saves the state or territory', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await saveJurisdictionAction({ country: 'AU', region: 'NSW' })).toEqual({ ok: true })
    expect(await getFirstProfile(vault)).toMatchObject({ jurisdiction: 'AU-NSW' })
    expect((await saveJurisdictionAction({ country: 'AU', region: 'XX' })).ok).toBe(false)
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
      ])
    ).toEqual({ ok: true })
    expect((await details()).addresses.map((address) => address.value)).toEqual([
      '8 Kauri Road, Auckland Tāmaki Makaurau 1010, New Zealand',
    ])
  })

  it('edits an address in place and rejects a five-digit Australian postcode', async () => {
    await createProfile(vault, FULL_PROFILE)
    const [home] = (await details()).addresses

    expect(
      await saveAddressesAction([{ id: home.id, ...PERSONA.address, line2: '', line1: '14 Banksia Street' }])
    ).toEqual({ ok: true })
    const [edited] = (await details()).addresses
    expect(edited).toMatchObject({ id: home.id, value: '14 Banksia Street, Paddington QLD 4064, Australia' })

    expect(
      await saveAddressesAction([{ id: home.id, ...PERSONA.address, line2: '', postcode: '40644' }])
    ).toEqual({
      ok: false,
      error: 'Some entries need another look.',
      fieldErrors: { '0.postcode': 'An Australian postcode has four digits' },
    })
    expect((await details()).addresses).toEqual([edited])
  })

  it("stores a phone number in E.164, reading local numbers as numbers of the profile's country", async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await savePhonesAction([{ number: '0491 570 156' }])).toEqual({ ok: true })
    expect((await details()).phones.map((phone) => phone.value)).toEqual(['+61491570156'])

    expect(await savePhonesAction([{ number: '0491 570 15' }])).toMatchObject({
      ok: false,
      fieldErrors: { '0.number': expect.stringContaining('Enter a valid phone number') },
    })
    expect((await details()).phones).toHaveLength(1)
  })

  it('adds a former name', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    expect(await saveFormerNamesAction([{ name: 'Zebediah Ashgrove' }])).toEqual({ ok: true })
    expect((await details()).formerNames.map((name) => name.value)).toEqual(['Zebediah Ashgrove'])
  })

  it('saves the email addresses and insists on one contact mailbox', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    const [contact] = (await details()).emails

    expect(
      await saveEmailsAction([
        { id: contact.id, address: PERSONA.email, isContact: false },
        { address: PERSONA.oldEmail, isContact: true },
      ])
    ).toEqual({ ok: true })
    expect((await details()).emails.map((email) => [email.value, email.isContactMailbox])).toEqual([
      ['zeb.quartermaine@example.test', false],
      ['zq.old@example.test', true],
    ])

    expect(await saveEmailsAction([{ address: PERSONA.email, isContact: false }])).toEqual({
      ok: false,
      error: 'Some entries need another look.',
      fieldErrors: { '': 'Choose the address brokers should reply to' },
    })
    expect(await saveEmailsAction([])).toMatchObject({ ok: false })
    expect((await details()).emails).toHaveLength(2)
  })

  it('rejects input that is not the form\'s shape without throwing', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    for (const bad of [undefined, null, 'text', 42, { length: 2 }]) {
      expect((await saveNameAction(bad)).ok).toBe(false)
      expect((await saveAddressesAction(bad)).ok).toBe(false)
      expect((await savePhonesAction(bad)).ok).toBe(false)
      expect((await saveEmailsAction(bad)).ok).toBe(false)
      expect((await saveFormerNamesAction(bad)).ok).toBe(false)
      expect((await saveJurisdictionAction(bad)).ok).toBe(false)
    }
  })
})
