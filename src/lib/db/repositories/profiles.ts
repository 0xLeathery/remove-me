/**
 * Profiles: who the requests are for.
 *
 * Plaintext columns: `jurisdiction` (for example `AU-QLD`) and flags.
 * Sealed: the name, as { firstName, middleName?, lastName }. Everything else
 * a person gives (email addresses, phone numbers, addresses, former names)
 * is an `identifiers` row: see `./identifiers`. Callers pass the handle from
 * `requireUnlocked()`.
 *
 * The app keeps a single profile; household profiles arrive later.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import type { Address, ProfileName } from '@/lib/profile/types'
import type { UnlockedVault } from '@/lib/vault'
import {
  addressDrafts,
  checkDrafts,
  emailDrafts,
  formerNameDrafts,
  phoneDrafts,
  sealDrafts,
  writeIdentifiers,
  type IdentifierDraft,
  type IdentifierKind,
  type SealedIdentifier,
} from './identifiers'

interface ProfileRow {
  id: string
  jurisdiction: string
  sealed: string
  onboarding_completed: number
  created_at: string
  updated_at: string
}

export interface Profile extends ProfileName {
  id: string
  /** Country and region, for example `AU-QLD`. */
  jurisdiction: string
  onboardingCompleted: boolean
  createdAt: string
  updatedAt: string
}

/** Everything a new profile is created with (the output of `profileInputSchema`). */
export interface NewProfile {
  name: ProfileName
  jurisdiction: string
  formerNames: { name: string }[]
  addresses: Address[]
  /** In E.164. */
  phones: { number: string }[]
  /** Exactly one with `isContact`: the mailbox requests are sent from and replies come to. */
  emails: { address: string; isContact: boolean }[]
}

/** Thrown by `createProfile` when the install already has a profile. */
export class ProfileExistsError extends Error {
  constructor() {
    super('A profile already exists')
    this.name = 'ProfileExistsError'
  }
}

const COLUMNS = 'id, jurisdiction, sealed, onboarding_completed, created_at, updated_at'

/** The sealed part of a profile row: only what was given. */
function nameSecret(name: ProfileName): ProfileName {
  return {
    firstName: name.firstName,
    ...(name.middleName ? { middleName: name.middleName } : {}),
    lastName: name.lastName,
  }
}

async function toProfile(vault: UnlockedVault, row: ProfileRow): Promise<Profile> {
  const secret = await vault.open<ProfileName>('profiles', row.id, row.sealed)
  return {
    id: row.id,
    jurisdiction: row.jurisdiction,
    firstName: secret.firstName,
    middleName: secret.middleName || undefined,
    lastName: secret.lastName,
    onboardingCompleted: row.onboarding_completed === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function firstRow(): ProfileRow | undefined {
  return getDb().get<ProfileRow>(`SELECT ${COLUMNS} FROM profiles ORDER BY created_at, id LIMIT 1`)
}

/**
 * Whether any profile has been saved. Needs no key, so it can be asked
 * before deciding where to send someone. Call only when a vault exists:
 * it opens the database.
 */
export function profileExists(): boolean {
  return getDb().get('SELECT 1 AS found FROM profiles LIMIT 1') !== undefined
}

/** The install's profile, or `null` when none has been saved yet. */
export async function getProfile(vault: UnlockedVault): Promise<Profile | null> {
  const row = firstRow()
  return row ? toProfile(vault, row) : null
}

/** One profile by ID, or `null`. */
export async function getProfileById(vault: UnlockedVault, id: string): Promise<Profile | null> {
  const row = getDb().get<ProfileRow>(`SELECT ${COLUMNS} FROM profiles WHERE id = ?`, id)
  return row ? toProfile(vault, row) : null
}

/**
 * Creates the install's profile with all its identifiers, in one
 * transaction: everything is written or nothing is.
 *
 * @throws ProfileExistsError when a profile already exists. The check is
 *   made inside the transaction, so of two saves started together only one
 *   creates a profile.
 * @throws Error when a list is over its limit or the emails do not hold
 *   exactly one contact mailbox
 */
export async function createProfile(vault: UnlockedVault, input: NewProfile): Promise<Profile> {
  const drafts: Array<[IdentifierKind, IdentifierDraft[]]> = [
    ['email', emailDrafts(input.emails)],
    ['phone', phoneDrafts(input.phones)],
    ['address', addressDrafts(input.addresses)],
    ['former_name', formerNameDrafts(input.formerNames)],
  ]
  for (const [kind, list] of drafts) checkDrafts(kind, list)
  if (profileExists()) throw new ProfileExistsError()

  // Seal first: sealing is asynchronous, the transaction is not.
  const profileId = randomUUID()
  const name = nameSecret(input.name)
  const sealedName = await vault.seal('profiles', profileId, name)
  const identifiers: SealedIdentifier[] = []
  for (const [kind, list] of drafts) identifiers.push(...(await sealDrafts(vault, kind, list, new Set())))
  const now = new Date().toISOString()

  const db = getDb()
  db.transaction(() => {
    // Sealing yielded to other requests: look again before writing.
    if (profileExists()) throw new ProfileExistsError()
    db.run(
      `INSERT INTO profiles (id, jurisdiction, sealed, onboarding_completed, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
      profileId,
      input.jurisdiction,
      sealedName,
      now,
      now
    )
    writeIdentifiers(profileId, identifiers, now)
  })

  return {
    id: profileId,
    jurisdiction: input.jurisdiction,
    ...name,
    middleName: name.middleName,
    onboardingCompleted: true,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * Replaces the profile's name.
 *
 * @returns false when there is no such profile
 */
export async function updateProfileName(
  vault: UnlockedVault,
  profileId: string,
  name: ProfileName
): Promise<boolean> {
  const sealed = await vault.seal('profiles', profileId, nameSecret(name))
  const result = getDb().run(
    'UPDATE profiles SET sealed = ?, updated_at = ? WHERE id = ?',
    sealed,
    new Date().toISOString(),
    profileId
  )
  return result.changes === 1
}

/**
 * Changes where the person lives (for example to `AU-NSW`). The code is a
 * plaintext column, so no key is needed.
 *
 * @returns false when there is no such profile
 */
export function updateProfileJurisdiction(profileId: string, jurisdiction: string): boolean {
  const result = getDb().run(
    'UPDATE profiles SET jurisdiction = ?, updated_at = ? WHERE id = ?',
    jurisdiction,
    new Date().toISOString(),
    profileId
  )
  return result.changes === 1
}
