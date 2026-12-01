import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb, getDbPath } from '@/lib/db'
import { migrations } from '@/lib/db/migrations'
import { lockVault } from '@/lib/vault/core'
import {
  getContactMailbox,
  getIdentifiersByIds,
  listIdentifiers,
  listProfileDetails,
  replaceAddresses,
  replaceEmails,
  replaceFormerNames,
  replacePhones,
} from '../identifiers'
import {
  ProfileExistsError,
  ProfileLimitError,
  ProfilesChangedError,
  countProfiles,
  createProfile,
  getFirstProfile,
  getProfileById,
  listProfiles,
  profileExists,
  updateProfileJurisdiction,
  updateProfileName,
} from '../profiles'
import {
  FULL_PROFILE,
  MINIMAL_PROFILE,
  PERSONA,
  PERSONA_SECRETS,
  SECOND_PROFILE,
  SECOND_SECRETS,
  containsText,
  createTestVault,
  vault,
  type TestVault,
} from './helpers'

let test: TestVault

beforeEach(async () => {
  test = await createTestVault()
})

afterEach(() => {
  test.cleanup()
})

describe('getFirstProfile', () => {
  it('returns null when nothing has been saved', async () => {
    expect(profileExists()).toBe(false)
    expect(await getFirstProfile(vault)).toBeNull()
    expect(await getProfileById(vault, 'no-such-id')).toBeNull()
  })
})

describe('createProfile', () => {
  it("stores the persona's whole profile and reads it back", async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(profileExists()).toBe(true)

    expect(await getFirstProfile(vault)).toMatchObject({
      id: saved.id,
      firstName: 'Zebediah',
      middleName: undefined,
      lastName: 'Quartermaine',
      jurisdiction: 'AU-QLD',
      onboardingCompleted: true,
    })
    expect(await getProfileById(vault, saved.id)).toMatchObject({ id: saved.id, lastName: 'Quartermaine' })

    const details = await listProfileDetails(vault, saved.id)
    expect(details.emails.map((email) => [email.value, email.isContactMailbox])).toEqual([
      ['zeb.quartermaine@example.test', true],
      ['zq.old@example.test', false],
    ])
    expect(details.phones.map((phone) => phone.value)).toEqual(['+61491570156'])
    expect(details.formerNames.map((name) => name.value)).toEqual(['Zebediah Ashgrove'])
    expect(details.addresses).toHaveLength(1)
    expect(details.addresses[0]).toMatchObject({
      kind: 'address',
      profileId: saved.id,
      value: '12 Banksia Street, Paddington QLD 4064, Australia',
      address: PERSONA.address,
      isContactMailbox: false,
    })
  })

  it('stores a middle name when there is one', async () => {
    await createProfile(vault, {
      ...MINIMAL_PROFILE,
      name: { firstName: 'Zebediah', middleName: 'Orlando', lastName: 'Quartermaine' },
    })
    expect(await getFirstProfile(vault)).toMatchObject({ middleName: 'Orlando' })
  })

  it('writes everything or nothing', async () => {
    // Two contact mailboxes: refused before anything is written.
    await expect(
      createProfile(vault, {
        ...FULL_PROFILE,
        emails: FULL_PROFILE.emails.map((email) => ({ ...email, isContact: true })),
      })
    ).rejects.toThrow(/contact mailbox/)
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(0)
    expect(getDb().all('SELECT id FROM identifiers')).toHaveLength(0)
  })

  it('refuses a second profile when it is saved as the first', async () => {
    const first = await createProfile(vault, MINIMAL_PROFILE)
    await expect(createProfile(vault, FULL_PROFILE)).rejects.toBeInstanceOf(ProfileExistsError)
    expect(getDb().all('SELECT id FROM profiles')).toEqual([{ id: first.id }])
    // Nothing of the refused profile was written.
    expect(await listIdentifiers(vault, first.id)).toHaveLength(1)
  })

  it('lets only one of two simultaneous first saves create the profile', async () => {
    const results = await Promise.allSettled([
      createProfile(vault, FULL_PROFILE),
      createProfile(vault, { ...MINIMAL_PROFILE, jurisdiction: 'AU-NSW' }),
      createProfile(vault, MINIMAL_PROFILE),
    ])
    const made = results.filter((result) => result.status === 'fulfilled')
    const refused = results.filter((result) => result.status === 'rejected')
    expect(made).toHaveLength(1)
    expect(refused).toHaveLength(2)
    for (const result of refused) expect(result.reason).toBeInstanceOf(ProfileExistsError)

    const rows = getDb().all<{ id: string }>('SELECT id FROM profiles')
    expect(rows).toHaveLength(1)
    // Every identifier belongs to the profile that won.
    expect(getDb().all('SELECT id FROM identifiers WHERE profile_id <> ?', rows[0].id)).toHaveLength(0)
  })

  it('adds another person to a vault that is read as holding one', async () => {
    const first = await createProfile(vault, FULL_PROFILE)
    expect(countProfiles()).toBe(1)

    const second = await createProfile(vault, SECOND_PROFILE, { after: 1 })
    expect(second.id).not.toBe(first.id)
    expect(countProfiles()).toBe(2)

    // In the order they were created: the first one made is the one a session starts with.
    expect((await listProfiles(vault)).map((profile) => [profile.id, profile.firstName, profile.jurisdiction])).toEqual([
      [first.id, 'Zebediah', 'AU-QLD'],
      [second.id, 'Marigold', 'AU-NSW'],
    ])
    expect((await getFirstProfile(vault))?.id).toBe(first.id)

    // Each has their own details and nobody else's.
    const hers = await listProfileDetails(vault, second.id)
    expect(hers.emails.map((email) => email.value)).toEqual(['marigold.q@example.test'])
    expect(hers.phones.map((phone) => phone.value)).toEqual(['+61491570157'])
    expect(hers.formerNames).toEqual([])
    const his = await listProfileDetails(vault, first.id)
    expect(his.emails.map((email) => email.value)).toEqual(['zeb.quartermaine@example.test', 'zq.old@example.test'])
    expect(await getContactMailbox(vault, second.id)).toMatchObject({ value: 'marigold.q@example.test' })
    expect(await getContactMailbox(vault, first.id)).toMatchObject({ value: 'zeb.quartermaine@example.test' })
  })

  it('adds nobody when the vault does not hold the number of people the page read', async () => {
    // "Add a person" pressed twice, or in two tabs: the second finds one more than it read.
    await createProfile(vault, FULL_PROFILE)
    const saves = await Promise.allSettled([
      createProfile(vault, SECOND_PROFILE, { after: 1 }),
      createProfile(vault, SECOND_PROFILE, { after: 1 }),
    ])
    expect(saves.filter((save) => save.status === 'fulfilled')).toHaveLength(1)
    const [refused] = saves.filter((save) => save.status === 'rejected')
    expect(refused.reason).toBeInstanceOf(ProfilesChangedError)
    expect(countProfiles()).toBe(2)

    await expect(createProfile(vault, SECOND_PROFILE, { after: 1 })).rejects.toBeInstanceOf(ProfilesChangedError)
    // An empty vault takes no "other" person: the first is saved as the first.
    test.cleanup()
    test = await createTestVault()
    await expect(createProfile(vault, SECOND_PROFILE, { after: 0 })).rejects.toBeInstanceOf(ProfilesChangedError)
    expect(countProfiles()).toBe(0)
  })

  it('holds eight people and no more', async () => {
    await createProfile(vault, MINIMAL_PROFILE)
    for (let held = 1; held < 8; held += 1) await createProfile(vault, SECOND_PROFILE, { after: held })
    expect(countProfiles()).toBe(8)

    await expect(createProfile(vault, SECOND_PROFILE, { after: 8 })).rejects.toBeInstanceOf(ProfileLimitError)
    expect(countProfiles()).toBe(8)
    expect(getDb().all('SELECT DISTINCT profile_id FROM identifiers')).toHaveLength(8)
  })

  it('refuses more than the limits allow', async () => {
    const address = FULL_PROFILE.addresses[0]
    await expect(
      createProfile(vault, { ...FULL_PROFILE, addresses: Array.from({ length: 6 }, () => address) })
    ).rejects.toThrow(/at most 5/i)
    await expect(createProfile(vault, { ...FULL_PROFILE, emails: [] })).rejects.toThrow(/contact mailbox/)
    expect(profileExists()).toBe(false)
  })

  it('writes nothing when the vault is locked', async () => {
    lockVault()
    await expect(createProfile(vault, FULL_PROFILE)).rejects.toThrow('The vault is locked')
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(0)
    expect(getDb().all('SELECT id FROM identifiers')).toHaveLength(0)
  })
})

describe('what the database file holds', () => {
  it('keeps every personal detail out of the plaintext columns and out of the file', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    await updateProfileName(vault, saved.id, { firstName: 'Zebediah', middleName: 'Orlando', lastName: 'Quartermaine' })

    const rows = [
      ...getDb().all<Record<string, unknown>>('SELECT * FROM profiles'),
      ...getDb().all<Record<string, unknown>>('SELECT * FROM identifiers'),
    ]
    expect(rows).toHaveLength(6)
    for (const row of rows) {
      const text = JSON.stringify(row)
      for (const secret of [...PERSONA_SECRETS, 'Orlando']) expect(text, secret).not.toContain(secret)
      expect(String(row.sealed)).toMatch(/^s1\./)
    }

    const bytes = test.fileBytes()
    for (const secret of [...PERSONA_SECRETS, 'Orlando']) {
      for (const spelling of [secret, secret.toLowerCase(), secret.toUpperCase()]) {
        expect(containsText(bytes, spelling), spelling).toBe(false)
      }
    }
  })
})

describe('two people in one file', () => {
  it('keeps both people\'s details out of the file', async () => {
    await createProfile(vault, FULL_PROFILE)
    await createProfile(vault, SECOND_PROFILE, { after: 1 })
    const bytes = test.fileBytes()
    for (const secret of [...PERSONA_SECRETS, ...SECOND_SECRETS]) {
      expect(containsText(bytes, secret), secret).toBe(false)
    }
  })

  it('changes one person and leaves the other as they were', async () => {
    const first = await createProfile(vault, FULL_PROFILE)
    const second = await createProfile(vault, SECOND_PROFILE, { after: 1 })

    await updateProfileName(vault, second.id, { firstName: 'Mari', lastName: 'Quartermaine' })
    updateProfileJurisdiction(second.id, 'AU-VIC')
    await replacePhones(vault, second.id, [])

    expect(await getProfileById(vault, second.id)).toMatchObject({ firstName: 'Mari', jurisdiction: 'AU-VIC' })
    expect(await getProfileById(vault, first.id)).toMatchObject({ firstName: 'Zebediah', jurisdiction: 'AU-QLD' })
    expect((await listProfileDetails(vault, first.id)).phones).toHaveLength(1)
    expect((await listProfileDetails(vault, second.id)).phones).toHaveLength(0)
  })

  it('does not find one person\'s details under the other\'s ID', async () => {
    const first = await createProfile(vault, FULL_PROFILE)
    const second = await createProfile(vault, SECOND_PROFILE, { after: 1 })
    const his = (await listIdentifiers(vault, first.id)).map((identifier) => identifier.id)
    expect(his.length).toBeGreaterThan(0)
    expect(await getIdentifiersByIds(vault, second.id, his)).toEqual([])
    expect(await getIdentifiersByIds(vault, first.id, his)).toHaveLength(his.length)
  })
})

describe('updating one section', () => {
  it('changes the name and nothing else', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    const before = await listIdentifiers(vault, saved.id)

    expect(
      await updateProfileName(vault, saved.id, { firstName: 'Zeb', middleName: 'Orlando', lastName: 'Quartermaine' })
    ).toBe(true)
    expect(await getFirstProfile(vault)).toMatchObject({
      id: saved.id,
      firstName: 'Zeb',
      middleName: 'Orlando',
      jurisdiction: 'AU-QLD',
    })
    expect(await listIdentifiers(vault, saved.id)).toEqual(before)
    expect(await updateProfileName(vault, 'no-such-id', { firstName: 'A', lastName: 'B' })).toBe(false)
  })

  it('changes the jurisdiction', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    expect(updateProfileJurisdiction(saved.id, 'AU-NSW')).toBe(true)
    expect(await getFirstProfile(vault)).toMatchObject({ firstName: 'Zebediah', jurisdiction: 'AU-NSW' })
    expect(updateProfileJurisdiction('no-such-id', 'AU-NSW')).toBe(false)
  })

  it('edits an address in place, keeping its ID, and adds and removes others in the order given', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    const [home] = (await listProfileDetails(vault, saved.id)).addresses

    const result = await replaceAddresses(vault, saved.id, [
      { line1: '8 Kauri Road', locality: 'Auckland', region: 'Auckland Region', country: 'NZ', label: 'previous' },
      { id: home.id, ...PERSONA.address, line1: '14 Banksia Street' },
    ])
    expect(result.map((address) => address.value)).toEqual([
      '8 Kauri Road, Auckland Auckland Region, New Zealand',
      '14 Banksia Street, Paddington QLD 4064, Australia',
    ])
    expect(result[1].id).toBe(home.id)
    expect(result[0].id).not.toBe(home.id)
    expect((await listProfileDetails(vault, saved.id)).addresses).toEqual(result)

    // Removing everything is allowed for addresses.
    expect(await replaceAddresses(vault, saved.id, [])).toEqual([])
    expect((await listProfileDetails(vault, saved.id)).addresses).toEqual([])
    // The other kinds were not touched.
    expect(await listIdentifiers(vault, saved.id)).toHaveLength(4)
  })

  it('replaces phone numbers and former names', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    const [mobile] = (await listProfileDetails(vault, saved.id)).phones

    const phones = await replacePhones(vault, saved.id, [{ id: mobile.id, number: '+61491570156' }, { number: '+61755501234' }])
    expect(phones.map((phone) => [phone.id === mobile.id, phone.value])).toEqual([
      [true, '+61491570156'],
      [false, '+61755501234'],
    ])

    const names = await replaceFormerNames(vault, saved.id, [{ name: 'Zebediah Ashgrove' }, { name: 'Zeb Ashgrove' }])
    expect(names.map((name) => name.value)).toEqual(['Zebediah Ashgrove', 'Zeb Ashgrove'])
    expect((await listProfileDetails(vault, saved.id)).formerNames).toEqual(names)
  })

  it('moves the contact mailbox to another address, keeping exactly one', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    const [contact, old] = (await listProfileDetails(vault, saved.id)).emails

    await replaceEmails(vault, saved.id, [
      { id: contact.id, address: contact.value, isContact: false },
      { id: old.id, address: old.value, isContact: true },
    ])
    expect(await getContactMailbox(vault, saved.id)).toMatchObject({ id: old.id, value: 'zq.old@example.test' })
    expect(getDb().all('SELECT id FROM identifiers WHERE is_contact_mailbox = 1')).toEqual([{ id: old.id }])

    await expect(replaceEmails(vault, saved.id, [])).rejects.toThrow(/contact mailbox/)
    await expect(
      replaceEmails(vault, saved.id, [{ id: contact.id, address: contact.value, isContact: false }])
    ).rejects.toThrow(/contact mailbox/)
    // A refused change leaves what was there.
    expect((await listProfileDetails(vault, saved.id)).emails).toHaveLength(2)
  })

  it('ignores an ID that is not one of this profile\'s rows of that kind', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    const details = await listProfileDetails(vault, saved.id)
    // The ID of an email row, passed as if it were a phone row: a new row is made instead.
    const phones = await replacePhones(vault, saved.id, [{ id: details.emails[0].id, number: '+61491570156' }])
    expect(phones[0].id).not.toBe(details.emails[0].id)
    expect((await listProfileDetails(vault, saved.id)).emails).toEqual(details.emails)
  })

  it('refuses more than the limits allow, and a profile that does not exist', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    const four = ['+61491570156', '+61491570157', '+61491570158', '+61491570159'].map((number) => ({ number }))
    await expect(replacePhones(vault, saved.id, four)).rejects.toThrow(/at most 3/i)
    expect((await listProfileDetails(vault, saved.id)).phones).toHaveLength(1)
    await expect(replacePhones(vault, 'no-such-id', [{ number: '+61491570156' }])).rejects.toThrow(/profile/i)
    expect(getDb().all("SELECT id FROM identifiers WHERE profile_id = 'no-such-id'")).toHaveLength(0)
  })

  it('finds identifiers by ID, in the order asked, leaving out unknown ones', async () => {
    const saved = await createProfile(vault, FULL_PROFILE)
    const details = await listProfileDetails(vault, saved.id)
    const found = await getIdentifiersByIds(vault, saved.id, [details.addresses[0].id, 'no-such-id', details.emails[1].id])
    expect(found.map((identifier) => identifier.kind)).toEqual(['address', 'email'])
    expect(found[1].value).toBe('zq.old@example.test')
  })
})

describe('a vault made by the first version (a name and one contact email)', () => {
  /**
   * Rebuilds the first version's file exactly: schema version 1 (no
   * `position` column), the profile sealed as { firstName, lastName }, and
   * one contact email sealed as { value }, written with that version's SQL.
   */
  async function downgradeToFirstVersion(): Promise<{ profileId: string; emailId: string }> {
    const profileId = '6f1c1d6e-0000-4000-8000-000000000001'
    const emailId = '6f1c1d6e-0000-4000-8000-000000000002'
    const sealedName = await vault.seal('profiles', profileId, { firstName: 'Zebediah', lastName: 'Quartermaine' })
    const sealedEmail = await vault.seal('identifiers', emailId, { value: 'zeb.quartermaine@example.test' })

    const path = getDbPath()
    closeDb()
    const raw = new DatabaseSync(path)
    raw.exec('ALTER TABLE identifiers DROP COLUMN position')
    // What later versions added to other tables goes too.
    raw.exec('ALTER TABLE requests DROP COLUMN complaint_sent_at')
    raw.exec('ALTER TABLE requests DROP COLUMN complaint_due_at')
    raw.exec('PRAGMA user_version = 1')
    raw
      .prepare(
        `INSERT INTO profiles (id, jurisdiction, sealed, onboarding_completed, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`
      )
      .run(profileId, 'AU-QLD', sealedName, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')
    raw
      .prepare(
        `INSERT INTO identifiers (id, profile_id, kind, sealed, is_contact_mailbox, created_at, updated_at)
         VALUES (?, ?, 'email', ?, 1, ?, ?)`
      )
      .run(emailId, profileId, sealedEmail, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')
    expect(raw.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
    expect(
      raw.prepare("SELECT name FROM pragma_table_info('identifiers') WHERE name = 'position'").all()
    ).toEqual([])
    raw.close()
    return { profileId, emailId }
  }

  it('is brought up to date when opened, and its profile loads', async () => {
    const { profileId, emailId } = await downgradeToFirstVersion()

    // Opening the database migrates it.
    expect(getDb().get<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(migrations.length)
    expect(profileExists()).toBe(true)
    expect(await getFirstProfile(vault)).toMatchObject({
      id: profileId,
      firstName: 'Zebediah',
      middleName: undefined,
      lastName: 'Quartermaine',
      jurisdiction: 'AU-QLD',
      onboardingCompleted: true,
    })
    expect(await getContactMailbox(vault, profileId)).toMatchObject({
      id: emailId,
      kind: 'email',
      value: 'zeb.quartermaine@example.test',
      isContactMailbox: true,
    })
    expect(await listProfileDetails(vault, profileId)).toMatchObject({
      emails: [{ id: emailId }],
      phones: [],
      addresses: [],
      formerNames: [],
    })
  })

  it('can then be filled in: the email keeps its ID, and the new details are added', async () => {
    const { profileId, emailId } = await downgradeToFirstVersion()

    await updateProfileName(vault, profileId, { firstName: 'Zebediah', middleName: 'Orlando', lastName: 'Quartermaine' })
    await replaceEmails(vault, profileId, [
      { id: emailId, address: 'zeb.quartermaine@example.test', isContact: true },
      { address: 'zq.old@example.test', isContact: false },
    ])
    await replaceAddresses(vault, profileId, [{ ...PERSONA.address }])
    await replacePhones(vault, profileId, [{ number: '+61491570156' }])
    await replaceFormerNames(vault, profileId, [{ name: 'Zebediah Ashgrove' }])

    expect(await getFirstProfile(vault)).toMatchObject({ id: profileId, middleName: 'Orlando' })
    const details = await listProfileDetails(vault, profileId)
    expect(details.emails.map((email) => email.id)[0]).toBe(emailId)
    expect(details.emails).toHaveLength(2)
    expect(details.addresses).toHaveLength(1)
    expect(details.phones).toHaveLength(1)
    expect(details.formerNames).toHaveLength(1)
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(1)
  })
})

describe('sealed values', () => {
  it('cannot be read from a row they were not sealed for', async () => {
    const saved = await createProfile(vault, MINIMAL_PROFILE)
    const db = getDb()
    const { sealed } = db.get<{ sealed: string }>('SELECT sealed FROM profiles WHERE id = ?', saved.id)!
    // Move the profile's sealed name into the identifier row.
    db.run('UPDATE identifiers SET sealed = ? WHERE profile_id = ?', sealed, saved.id)
    await expect(listIdentifiers(vault, saved.id)).rejects.toThrow()
  })
})
