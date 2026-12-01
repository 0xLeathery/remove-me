import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FULL_PROFILE, PERSONA, createTestVault, vault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import {
  listProfileDetails,
  replaceAddresses,
  replaceEmails,
  replacePhones,
  type ProfileDetails,
} from '@/lib/db/repositories/identifiers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { getRequest, type RequestRecord } from '@/lib/db/repositories/requests'
import { disclosedDetails, disclosedRecord, formFieldValues } from '../disclosed'
import { markSent, prepareRequest } from '../prepare'

let test: TestVault
let details: ProfileDetails
let profileId: string

beforeEach(async () => {
  test = await createTestVault()
  profileId = (await createProfile(vault, FULL_PROFILE)).id
  details = await listProfileDetails(vault, profileId)
})

afterEach(() => {
  test.cleanup()
})

async function request(brokerSlug: string, identifierIds: string[]): Promise<RequestRecord> {
  const result = await prepareRequest(vault, {
    brokerSlug,
    kind: 'stop_marketing',
    channel: brokerSlug === 'experian-au' ? 'web_form' : 'email',
    identifierIds,
    today: '2026-12-01',
  })
  if (!result.ok) throw new Error(result.reason)
  return (await getRequest(vault, result.id))!
}

describe('disclosedDetails', () => {
  it('lists the name and the contact email for a request with nothing else ticked', async () => {
    const disclosed = await disclosedDetails(vault, await request('equifax-marketing-au', []))
    expect(disclosed.list).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
    ])
    expect(disclosed.missing).toBe(0)
  })

  it('lists each ticked detail under its kind', async () => {
    const ids = [details.formerNames[0].id, details.emails[1].id, details.phones[0].id, details.addresses[0].id]
    const disclosed = await disclosedDetails(vault, await request('equifax-marketing-au', ids))
    expect(disclosed.list).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
      { label: 'Former name', value: PERSONA.formerName },
      { label: 'Other email', value: PERSONA.oldEmail },
      { label: 'Phone', value: '+61 491 570 156' },
      { label: 'Address', value: '12 Banksia Street, Paddington QLD 4064, Australia' },
    ])
  })

  it('counts a detail that has since left the profile instead of showing it', async () => {
    const made = await request('equifax-marketing-au', [details.phones[0].id, details.addresses[0].id])
    await replacePhones(vault, profileId, [])
    const disclosed = await disclosedDetails(vault, made)
    expect(disclosed.list.map((item) => item.label)).toEqual(['Name', 'Email', 'Address'])
    expect(disclosed.missing).toBe(1)
  })

  it('shows a detail as the profile has it now: the row keeps its ID when edited', async () => {
    const made = await request('equifax-marketing-au', [details.addresses[0].id])
    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id, line1: '14 Banksia Street' },
    ])
    const disclosed = await disclosedDetails(vault, made)
    expect(disclosed.list.at(-1)).toEqual({
      label: 'Address',
      value: '14 Banksia Street, Paddington QLD 4064, Australia',
    })
  })
})

const clock = { today: '2026-12-01', serverToday: '2026-12-01' }
const ADDRESS = '12 Banksia Street, Paddington QLD 4064, Australia'

describe('disclosedRecord', () => {

  it('is the profile as it is now while the request is a draft', async () => {
    const made = await request('equifax-marketing-au', [details.addresses[0].id])
    expect(await disclosedRecord(vault, made)).toEqual({
      asSent: false,
      missing: 0,
      list: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
        { label: 'Address', value: ADDRESS },
      ],
    })
  })

  it('is what the request said on the day it was sent, whatever the profile says later', async () => {
    const made = await request('equifax-marketing-au', [details.phones[0].id, details.addresses[0].id])
    expect(await markSent(vault, made.id, { sentDate: '2026-12-01' }, clock)).toEqual({ ok: true })

    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' },
    ])
    await replacePhones(vault, profileId, [])

    const sent = (await getRequest(vault, made.id))!
    expect(await disclosedRecord(vault, sent)).toEqual({
      asSent: true,
      missing: 0,
      list: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
        { label: 'Phone', value: '+61 491 570 156' },
        { label: 'Address', value: ADDRESS },
      ],
    })
  })

  it('records what a submitted web form was given, too', async () => {
    const made = await request('experian-au', [details.addresses[0].id])
    await markSent(vault, made.id, { sentDate: '2026-12-01' }, clock)
    await replaceAddresses(vault, profileId, [])
    const record = await disclosedRecord(vault, (await getRequest(vault, made.id))!)
    expect(record.asSent).toBe(true)
    expect(record.list.at(-1)).toEqual({ label: 'Address', value: ADDRESS })
  })

  it('falls back to the profile as it is now for a request sent before snapshots were kept', async () => {
    const made = await request('equifax-marketing-au', [details.addresses[0].id])
    await markSent(vault, made.id, { sentDate: '2026-12-01' }, clock)
    // What an earlier version stored: no `disclosed` in the sealed part.
    const sent = (await getRequest(vault, made.id))!
    const older = { ...sent.letter }
    delete older.disclosed
    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' },
    ])

    const record = await disclosedRecord(vault, { ...sent, letter: older })
    expect(record.asSent).toBe(false)
    expect(record.list.at(-1)?.value).toBe('99 Wattle Road, Paddington QLD 4064, Australia')
  })
})

/** The contact mailbox is taken off the profile and another address made the contact; the old "other email" stays. */
async function replaceContactMailbox(): Promise<void> {
  await replaceEmails(vault, profileId, [
    { address: NEW_CONTACT, isContact: true },
    { id: details.emails[1].id, address: PERSONA.oldEmail, isContact: false },
  ])
}

const NEW_CONTACT = 'zeb.new@example.test'

describe('the contact email of a draft', () => {
  it('is the mailbox the request was prepared with, while the profile still has it', async () => {
    const disclosed = await disclosedDetails(vault, await request('experian-au', [details.emails[1].id]))
    expect(disclosed.contactEmail).toBe(PERSONA.email)
  })

  it('is the profile\'s contact mailbox now when that one has been taken off the profile, never another email', async () => {
    const made = await request('experian-au', [details.emails[1].id])
    await replaceContactMailbox()

    const disclosed = await disclosedDetails(vault, made)
    expect(disclosed.contactEmail).toBe(NEW_CONTACT)
    // The record says the same as the form's Email field: the contact email is given, and named as such.
    expect(disclosed.list).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: NEW_CONTACT },
      { label: 'Other email', value: PERSONA.oldEmail },
    ])
    expect(disclosed.missing).toBe(1)
  })

  it('is named "Email" when the person made a chosen other email the contact', async () => {
    const made = await request('experian-au', [details.emails[1].id])
    await replaceEmails(vault, profileId, [{ id: details.emails[1].id, address: PERSONA.oldEmail, isContact: true }])

    const disclosed = await disclosedDetails(vault, made)
    expect(disclosed.contactEmail).toBe(PERSONA.oldEmail)
    expect(disclosed.list).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.oldEmail },
    ])
  })

  it('goes into what a web form is recorded as having been given', async () => {
    const made = await request('experian-au', [])
    await replaceContactMailbox()
    await markSent(vault, made.id, { sentDate: '2026-12-01' }, clock)

    const record = await disclosedRecord(vault, (await getRequest(vault, made.id))!)
    expect(record.list).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: NEW_CONTACT },
    ])
  })
})

describe('formFieldValues', () => {
  it('gives each kind of form field the matching disclosed details', async () => {
    const made = await request('experian-au', [details.phones[0].id, details.addresses[0].id, details.emails[1].id])
    const disclosed = await disclosedDetails(vault, made)
    expect(formFieldValues(disclosed)).toEqual({
      first_name: ['Zebediah'],
      last_name: ['Quartermaine'],
      full_name: ['Zebediah Quartermaine'],
      email: [PERSONA.email],
      // In international form, as letters write it: a form may be run from another country.
      phone: ['+61 491 570 156'],
      address: ['12 Banksia Street, Paddington QLD 4064, Australia'],
      none: [],
    })
  })

  it('has nothing for a phone or an address that was not ticked', async () => {
    const disclosed = await disclosedDetails(vault, await request('experian-au', []))
    const values = formFieldValues(disclosed)
    expect(values.phone).toEqual([])
    expect(values.address).toEqual([])
    expect(values.email).toEqual([PERSONA.email])
  })

  it('always puts the contact email in the Email field, not the first email that is left', async () => {
    const made = await request('experian-au', [details.emails[1].id])
    await replaceContactMailbox()

    const values = formFieldValues(await disclosedDetails(vault, made))
    expect(values.email).toEqual([NEW_CONTACT])
  })
})
