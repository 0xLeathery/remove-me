import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FULL_PROFILE, PERSONA, createTestVault, vault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import { listProfileDetails, replaceAddresses, replacePhones, type ProfileDetails } from '@/lib/db/repositories/identifiers'
import { createProfile } from '@/lib/db/repositories/profiles'
import { getRequest, type RequestRecord } from '@/lib/db/repositories/requests'
import { disclosedDetails, formFieldValues } from '../disclosed'
import { prepareRequest } from '../prepare'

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

describe('formFieldValues', () => {
  it('gives each kind of form field the matching disclosed details', async () => {
    const made = await request('experian-au', [details.phones[0].id, details.addresses[0].id, details.emails[1].id])
    const disclosed = await disclosedDetails(vault, made)
    expect(formFieldValues(disclosed, 'AU')).toEqual({
      first_name: ['Zebediah'],
      last_name: ['Quartermaine'],
      full_name: ['Zebediah Quartermaine'],
      email: [PERSONA.email],
      // Written the way an Australian form expects a local number.
      phone: ['0491 570 156'],
      address: ['12 Banksia Street, Paddington QLD 4064, Australia'],
      none: [],
    })
  })

  it('has nothing for a phone or an address that was not ticked', async () => {
    const disclosed = await disclosedDetails(vault, await request('experian-au', []))
    const values = formFieldValues(disclosed, 'AU')
    expect(values.phone).toEqual([])
    expect(values.address).toEqual([])
    expect(values.email).toEqual([PERSONA.email])
  })
})
