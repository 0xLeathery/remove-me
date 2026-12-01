import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FULL_PROFILE, PERSONA, createTestVault, vault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import {
  listProfileDetails,
  replaceAddresses,
  replaceEmails,
  replacePhones,
  type ProfileDetails,
} from '@/lib/db/repositories/identifiers'
import { createProfile, updateProfileName } from '@/lib/db/repositories/profiles'
import { changeRequest, getRequest, type RequestRecord } from '@/lib/db/repositories/requests'
import { useFixtureRegistry, FIXTURE_FORMS } from '@/test-support/registry'
import {
  checkLetterDetails,
  disclosedDetails,
  disclosedRecord,
  formFieldValues,
  webFormDisclosure,
} from '../disclosed'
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
// A letter's list keeps each address's own first line, place and postcode beside its one line (as-sent.ts).
const ADDRESS_FIELDS = { line1: '12 Banksia Street', locality: 'Paddington', postcode: '4064' }

describe('disclosedRecord', () => {

  it('is what the letter carries while a letter is a draft, whatever the profile says since it was written', async () => {
    const made = await request('equifax-marketing-au', [details.addresses[0].id])
    const inLetter = {
      sealed: true,
      missing: 0,
      list: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
        { label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS },
      ],
    }
    expect(await disclosedRecord(vault, made)).toEqual(inLetter)

    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' },
    ])
    expect(await disclosedRecord(vault, (await getRequest(vault, made.id))!)).toEqual(inLetter)
  })

  it('is the profile as it is now while a web form is a draft: the person copies the values when they submit it', async () => {
    const made = await request('experian-au', [details.addresses[0].id])
    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' },
    ])
    expect(await disclosedRecord(vault, made)).toEqual({
      sealed: false,
      missing: 0,
      list: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
        { label: 'Address', value: '99 Wattle Road, Paddington QLD 4064, Australia' },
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
      sealed: true,
      missing: 0,
      list: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
        { label: 'Phone', value: '+61 491 570 156' },
        { label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS },
      ],
    })
  })

  it('records what a submitted web form was given, too', async () => {
    const made = await request('experian-au', [details.addresses[0].id])
    await markSent(vault, made.id, { sentDate: '2026-12-01' }, clock)
    await replaceAddresses(vault, profileId, [])
    const record = await disclosedRecord(vault, (await getRequest(vault, made.id))!)
    expect(record.sealed).toBe(true)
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
    expect(record.sealed).toBe(false)
    expect(record.list.at(-1)?.value).toBe('99 Wattle Road, Paddington QLD 4064, Australia')
  })
})

describe('checkLetterDetails', () => {
  const NEW_ADDRESS = '99 Wattle Road, Paddington QLD 4064, Australia'
  const NEW_ADDRESS_FIELDS = { ...ADDRESS_FIELDS, line1: '99 Wattle Road' }
  const moveHouse = () =>
    replaceAddresses(vault, profileId, [{ ...PERSONA.address, id: details.addresses[0].id, line1: '99 Wattle Road' }])
  const again = async (made: RequestRecord) => (await getRequest(vault, made.id))!

  it('finds nothing to say while the profile still gives what the letter carries', async () => {
    const made = await request('equifax-marketing-au', [details.addresses[0].id, details.phones[0].id])
    expect(await checkLetterDetails(vault, made)).toEqual({ state: 'current' })
  })

  it('says so when a chosen detail has been changed since the letter was written, with both lists', async () => {
    const made = await request('equifax-marketing-au', [details.addresses[0].id, details.phones[0].id])
    await moveHouse()

    expect(await checkLetterDetails(vault, await again(made))).toEqual({
      state: 'changed',
      inLetter: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
        { label: 'Phone', value: '+61 491 570 156' },
        { label: 'Address', value: ADDRESS, address: ADDRESS_FIELDS },
      ],
      now: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
        { label: 'Phone', value: '+61 491 570 156' },
        { label: 'Address', value: NEW_ADDRESS, address: NEW_ADDRESS_FIELDS },
      ],
    })
  })

  it('says so when a chosen detail has been taken off the profile', async () => {
    const made = await request('equifax-marketing-au', [details.addresses[0].id, details.phones[0].id])
    await replacePhones(vault, profileId, [])

    const check = await checkLetterDetails(vault, await again(made))
    expect(check).toMatchObject({ state: 'changed' })
    if (check.state !== 'changed') throw new Error('unreachable')
    expect(check.inLetter.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Phone', 'Address'])
    expect(check.now?.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Address'])
  })

  it('says so when the name or the contact email has changed: every letter gives both', async () => {
    const renamed = await request('equifax-marketing-au', [])
    await updateProfileName(vault, profileId, { firstName: 'Zeb', lastName: PERSONA.lastName })
    expect(await checkLetterDetails(vault, await again(renamed))).toMatchObject({
      state: 'changed',
      now: [
        { label: 'Name', value: 'Zeb Quartermaine' },
        { label: 'Email', value: PERSONA.email },
      ],
    })
    await updateProfileName(vault, profileId, { firstName: PERSONA.firstName, lastName: PERSONA.lastName })
    expect(await checkLetterDetails(vault, await again(renamed))).toEqual({ state: 'current' })

    await replaceContactMailbox()
    expect(await checkLetterDetails(vault, await again(renamed))).toMatchObject({
      state: 'changed',
      inLetter: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: PERSONA.email },
      ],
      now: [
        { label: 'Name', value: 'Zebediah Quartermaine' },
        { label: 'Email', value: NEW_CONTACT },
      ],
    })
  })

  it('is not moved by a change to a detail the letter does not carry', async () => {
    const made = await request('equifax-marketing-au', [details.phones[0].id])
    await moveHouse()
    await replaceEmails(vault, profileId, [{ id: details.emails[0].id, address: PERSONA.email, isContact: true }])
    expect(await checkLetterDetails(vault, await again(made))).toEqual({ state: 'current' })
  })

  it('has nothing to compare for a web form, a sent letter, or a draft written before lists were sealed with letters', async () => {
    const form = await request('experian-au', [details.addresses[0].id])
    const sent = await request('equifax-marketing-au', [details.addresses[0].id])
    await markSent(vault, sent.id, { sentDate: '2026-12-01' }, clock)
    const older = await request('quantium-au', [details.addresses[0].id])
    const withoutList = { ...older.letter }
    delete withoutList.disclosed
    await changeRequest(vault, older, { letter: withoutList })
    await moveHouse()

    for (const made of [form, sent, older]) {
      expect(await checkLetterDetails(vault, await again(made)), made.brokerSlug).toEqual({ state: 'current' })
    }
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
      // The same address in the pieces some forms ask for one by one.
      address_line1: ['12 Banksia Street'],
      address_line2: [],
      locality: ['Paddington'],
      region: ['QLD'],
      postcode: ['4064'],
      // The persona has no middle name. The country is the one they live in.
      middle_name: [],
      country: ['Australia'],
      none: [],
    })
  })

  it('gives a middle name when the profile has one, and each chosen address its own parts', async () => {
    await updateProfileName(vault, profileId, { firstName: 'Zebediah', middleName: 'Ignatius', lastName: 'Quartermaine' })
    await replaceAddresses(vault, profileId, [
      { ...PERSONA.address, id: details.addresses[0].id },
      { line1: 'Unit 3', line2: '7 Wattle Lane', locality: 'Newtown', region: 'NSW', postcode: '2042', country: 'AU', label: 'previous' },
    ])
    const addresses = (await listProfileDetails(vault, profileId)).addresses
    const made = await request('experian-au', addresses.map((address) => address.id))

    const values = formFieldValues(await disclosedDetails(vault, made))
    expect(values.middle_name).toEqual(['Ignatius'])
    expect(values.address_line1).toEqual(['12 Banksia Street', 'Unit 3'])
    expect(values.address_line2).toEqual(['7 Wattle Lane'])
    expect(values.locality).toEqual(['Paddington', 'Newtown'])
    expect(values.region).toEqual(['QLD', 'NSW'])
    expect(values.postcode).toEqual(['4064', '2042'])
    // Still never part of the name a request gives.
    expect(values.full_name).toEqual(['Zebediah Quartermaine'])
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

describe('webFormDisclosure: what a form with recorded fields is given', () => {
  let fixture: ReturnType<typeof useFixtureRegistry>

  beforeEach(() => {
    fixture = useFixtureRegistry()
  })

  afterEach(() => {
    fixture.cleanup()
  })

  async function optOut(identifierIds: string[] = []): Promise<RequestRecord> {
    const result = await prepareRequest(vault, {
      brokerSlug: FIXTURE_FORMS.slug,
      kind: 'stop_marketing',
      identifierIds,
      today: '2026-12-01',
    })
    if (!result.ok) throw new Error(result.reason)
    return (await getRequest(vault, result.id))!
  }

  it('adds the country a form asks for, and nothing for a middle name the profile does not have', async () => {
    const disclosed = await webFormDisclosure(vault, await optOut())
    expect(disclosed.list).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: PERSONA.email },
      { label: 'Country', value: 'Australia' },
    ])
  })

  it('adds the middle name only because this form requires one', async () => {
    await updateProfileName(vault, profileId, { firstName: 'Zebediah', middleName: 'Ignatius', lastName: 'Quartermaine' })
    const request = await optOut([details.addresses[0].id])
    expect((await webFormDisclosure(vault, request)).list).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Middle name', value: 'Ignatius' },
      { label: 'Email', value: PERSONA.email },
      { label: 'Address', value: '12 Banksia Street, Paddington QLD 4064, Australia' },
      { label: 'Country', value: 'Australia' },
    ])

    // Not required: the middle name stays out, of the page and of the record.
    const entry = (await import('@/lib/registry')).getRegistry().brokers.find((broker) => broker.slug === FIXTURE_FORMS.slug)!
    for (const channel of entry.channels) {
      if (channel.type !== 'web_form') continue
      channel.form_fields = channel.form_fields?.map((field) => (field.value === 'middle_name' ? { ...field, required: false } : field))
    }
    expect((await webFormDisclosure(vault, request)).list.map((detail) => detail.label)).toEqual(['Name', 'Email', 'Address', 'Country'])
  })

  it('is what the record holds once the form is recorded as submitted', async () => {
    await updateProfileName(vault, profileId, { firstName: 'Zebediah', middleName: 'Ignatius', lastName: 'Quartermaine' })
    const request = await optOut()
    // The draft's page shows the same list before it is submitted.
    expect((await disclosedRecord(vault, request)).list.map((detail) => detail.label)).toEqual(['Name', 'Middle name', 'Email', 'Country'])

    await markSent(vault, request.id, { sentDate: '2026-12-01' }, { today: '2026-12-01', serverToday: '2026-12-01' })
    expect((await getRequest(vault, request.id))?.letter.disclosed).toEqual([
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Middle name', value: 'Ignatius' },
      { label: 'Email', value: PERSONA.email },
      { label: 'Country', value: 'Australia' },
    ])
  })

  it('adds nothing for a form whose fields are not recorded, or that asks for neither', async () => {
    await updateProfileName(vault, profileId, { firstName: 'Zebediah', middleName: 'Ignatius', lastName: 'Quartermaine' })
    // Experian's recorded fields ask for no middle name and no country.
    const experian = await request('experian-au', [])
    expect((await webFormDisclosure(vault, experian)).list.map((detail) => detail.label)).toEqual(['Name', 'Email'])
    // The correction form of the made-up broker has no recorded fields.
    const result = await prepareRequest(vault, {
      brokerSlug: FIXTURE_FORMS.slug,
      kind: 'correction',
      channel: 'web_form',
      correction: 'The street number should be 12.',
      today: '2026-12-01',
    })
    if (!result.ok) throw new Error(result.reason)
    const correction = (await getRequest(vault, result.id))!
    expect((await webFormDisclosure(vault, correction)).list.map((detail) => detail.label)).toEqual(['Name', 'Email'])
  })
})
