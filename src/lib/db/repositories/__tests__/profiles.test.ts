import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/lib/db'
import { lockVault } from '@/lib/vault/core'
import { getContactMailbox, listIdentifiers } from '../identifiers'
import { getProfile, saveMinimalProfile } from '../profiles'
import { PERSONA, containsText, createTestVault, vault, type TestVault } from './helpers'

let test: TestVault

beforeEach(async () => {
  test = await createTestVault()
})

afterEach(() => {
  test.cleanup()
})

const input = {
  firstName: PERSONA.firstName,
  lastName: PERSONA.lastName,
  email: PERSONA.email,
  jurisdiction: PERSONA.jurisdiction,
}

describe('getProfile', () => {
  it('returns null when nothing has been saved', async () => {
    expect(await getProfile(vault)).toBeNull()
  })
})

describe('saveMinimalProfile', () => {
  it('stores the name, the jurisdiction and one contact email, and reads them back', async () => {
    const saved = await saveMinimalProfile(vault, input)
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/)

    const profile = await getProfile(vault)
    expect(profile).toMatchObject({
      id: saved.id,
      firstName: 'Zebediah',
      lastName: 'Quartermaine',
      jurisdiction: 'AU-QLD',
    })

    const mailbox = await getContactMailbox(vault, saved.id)
    expect(mailbox).toMatchObject({
      profileId: saved.id,
      kind: 'email',
      value: 'zeb.quartermaine@example.test',
      isContactMailbox: true,
    })
  })

  it('updates the same profile and the same email row on a second save', async () => {
    const first = await saveMinimalProfile(vault, input)
    const mailbox = await getContactMailbox(vault, first.id)

    const second = await saveMinimalProfile(vault, {
      ...input,
      firstName: 'Zeb',
      email: 'zq@example.test',
      jurisdiction: 'AU-NSW',
    })
    expect(second.id).toBe(first.id)

    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(1)
    expect(await getProfile(vault)).toMatchObject({ firstName: 'Zeb', jurisdiction: 'AU-NSW' })

    const identifiers = await listIdentifiers(vault, first.id)
    expect(identifiers).toHaveLength(1)
    expect(identifiers[0]).toMatchObject({ id: mailbox?.id, value: 'zq@example.test' })
  })

  it('keeps personal details out of every plaintext column and out of the file', async () => {
    await saveMinimalProfile(vault, input)

    const profileRow = getDb().get<Record<string, unknown>>('SELECT * FROM profiles')
    const identifierRow = getDb().get<Record<string, unknown>>('SELECT * FROM identifiers')
    for (const row of [profileRow, identifierRow]) {
      const text = JSON.stringify(row)
      for (const secret of [PERSONA.firstName, PERSONA.lastName, PERSONA.email]) {
        expect(text).not.toContain(secret)
      }
    }
    expect(String(profileRow?.sealed)).toMatch(/^s1\./)
    expect(String(identifierRow?.sealed)).toMatch(/^s1\./)

    const bytes = test.fileBytes()
    for (const secret of [PERSONA.firstName, PERSONA.lastName, PERSONA.email]) {
      expect(containsText(bytes, secret), secret).toBe(false)
    }
  })

  it('writes nothing when the vault is locked', async () => {
    lockVault()
    await expect(saveMinimalProfile(vault, input)).rejects.toThrow('The vault is locked')
    expect(getDb().all('SELECT id FROM profiles')).toHaveLength(0)
    expect(getDb().all('SELECT id FROM identifiers')).toHaveLength(0)
  })
})

describe('sealed values', () => {
  it('cannot be read from a row they were not sealed for', async () => {
    const saved = await saveMinimalProfile(vault, input)
    const db = getDb()
    const { sealed } = db.get<{ sealed: string }>('SELECT sealed FROM profiles WHERE id = ?', saved.id)!
    // Move the profile's sealed name into the identifier row.
    db.run('UPDATE identifiers SET sealed = ? WHERE profile_id = ?', sealed, saved.id)
    await expect(listIdentifiers(vault, saved.id)).rejects.toThrow()
  })
})
