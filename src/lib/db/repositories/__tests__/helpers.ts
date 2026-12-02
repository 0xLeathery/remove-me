/**
 * Shared setup for repository tests: a temporary data directory holding a
 * real vault (with a cheap key derivation), and a sealing handle like the
 * one `requireUnlocked()` gives pages.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDb, getDb, getDbPath } from '@/lib/db'
import type { NewProfile } from '@/lib/db/repositories/profiles'
import { forProfile, type ProfileVault } from '@/lib/profile/scope'
import type { UnlockedVault } from '@/lib/vault'
import { createVault, lockVault, openSealed, seal } from '@/lib/vault/core'

/** The only identity that may appear in tests. */
export const PERSONA = {
  firstName: 'Zebediah',
  lastName: 'Quartermaine',
  formerName: 'Zebediah Ashgrove',
  email: 'zeb.quartermaine@example.test',
  oldEmail: 'zq.old@example.test',
  /** As the persona would type it, and as it is stored. */
  mobile: '0491 570 156',
  mobileE164: '+61491570156',
  address: {
    line1: '12 Banksia Street',
    locality: 'Paddington',
    region: 'QLD',
    postcode: '4064',
    country: 'AU',
    label: 'home',
  },
  jurisdiction: 'AU-QLD',
} as const

/** What the first version of the app stored: a name, one contact email, a jurisdiction. */
export const MINIMAL_PROFILE: NewProfile = {
  name: { firstName: PERSONA.firstName, lastName: PERSONA.lastName },
  jurisdiction: PERSONA.jurisdiction,
  formerNames: [],
  addresses: [],
  phones: [],
  emails: [{ address: PERSONA.email, isContact: true }],
}

/** The persona's whole profile, as the onboarding wizard saves it. */
export const FULL_PROFILE: NewProfile = {
  name: { firstName: PERSONA.firstName, lastName: PERSONA.lastName },
  jurisdiction: PERSONA.jurisdiction,
  formerNames: [{ name: PERSONA.formerName }],
  addresses: [{ ...PERSONA.address }],
  phones: [{ number: PERSONA.mobileE164 }],
  emails: [
    { address: PERSONA.email, isContact: true },
    { address: PERSONA.oldEmail, isContact: false },
  ],
}

/** Every piece of the persona that must never be readable in the database file. */
export const PERSONA_SECRETS = [
  PERSONA.firstName,
  PERSONA.lastName,
  'Ashgrove',
  PERSONA.email,
  PERSONA.oldEmail,
  PERSONA.mobileE164,
  '491570156',
  'Banksia',
  PERSONA.address.locality,
] as const

/** The second person of the household in tests. */
export const SECOND_PERSONA = {
  firstName: 'Marigold',
  lastName: 'Quartermaine',
  email: 'marigold.q@example.test',
  mobile: '0491 570 157',
  mobileE164: '+61491570157',
  address: {
    line1: '7 Wattle Lane',
    locality: 'Newtown',
    region: 'NSW',
    postcode: '2042',
    country: 'AU',
    label: 'home',
  },
  jurisdiction: 'AU-NSW',
} as const

/** The second persona's whole profile, as "Add a person" saves it. */
export const SECOND_PROFILE: NewProfile = {
  name: { firstName: SECOND_PERSONA.firstName, lastName: SECOND_PERSONA.lastName },
  jurisdiction: SECOND_PERSONA.jurisdiction,
  formerNames: [],
  addresses: [{ ...SECOND_PERSONA.address }],
  phones: [{ number: SECOND_PERSONA.mobileE164 }],
  emails: [{ address: SECOND_PERSONA.email, isContact: true }],
}

/** What is the second persona's alone (the two share a last name). */
export const SECOND_SECRETS = [
  SECOND_PERSONA.firstName,
  SECOND_PERSONA.email,
  SECOND_PERSONA.mobileE164,
  '491570157',
  'Wattle',
  SECOND_PERSONA.address.locality,
] as const

/** The sealing handle with no profile to it, as `requireUnlocked()` gives it. */
export const unscoped: UnlockedVault = { seal, open: openSealed }

/**
 * The handle most tests use, as a session that has not switched person has
 * it: for the rows of the first profile created (the app's own rule for
 * who is active after an unlock). Before any profile exists it names a
 * profile that is not there, so every scoped read finds nothing.
 *
 * A test about two people makes a handle for each with `actingAs`.
 */
export const vault: ProfileVault = {
  seal,
  open: openSealed,
  get profileId(): string {
    const first = getDb().get<{ id: string }>('SELECT id FROM profiles ORDER BY created_at, rowid LIMIT 1')
    return first?.id ?? 'no-profile-yet'
  },
}

/** The handle for one person's rows, as the app's guard gives it once that person is active. */
export function actingAs(profile: { id: string } | string): ProfileVault {
  return forProfile(unscoped, typeof profile === 'string' ? profile : profile.id)
}

export interface TestVault {
  dir: string
  /** Closes the database and returns the file's bytes. */
  fileBytes(): Buffer
  cleanup(): void
}

export async function createTestVault(): Promise<TestVault> {
  const saved = process.env.REMOVE_ME_DATA_DIR
  const dir = mkdtempSync(join(tmpdir(), 'remove-me-repo-'))
  process.env.REMOVE_ME_DATA_DIR = dir
  await createVault('correct horse battery staple', { kdfParams: { N: 2 ** 14, r: 8, p: 1 } })

  return {
    dir,
    fileBytes() {
      const path = getDbPath()
      closeDb()
      return readFileSync(path)
    },
    cleanup() {
      lockVault()
      closeDb()
      rmSync(dir, { recursive: true, force: true })
      if (saved === undefined) delete process.env.REMOVE_ME_DATA_DIR
      else process.env.REMOVE_ME_DATA_DIR = saved
    },
  }
}

/** Fails when `needle` appears in `haystack` as UTF-8 or UTF-16 (either byte order). */
export function containsText(haystack: Buffer, needle: string): boolean {
  const utf16le = Buffer.from(needle, 'utf16le')
  const utf16be = Buffer.from(utf16le).swap16()
  return (
    haystack.includes(Buffer.from(needle, 'utf8')) ||
    haystack.includes(utf16le) ||
    haystack.includes(utf16be)
  )
}
