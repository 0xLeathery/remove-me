/**
 * Profiles: who the requests are for.
 *
 * Plaintext columns: `jurisdiction` (for example `AU-QLD`) and flags.
 * Sealed: the name, as { firstName, middleName?, lastName }. Everything else
 * a person gives (email addresses, phone numbers, addresses, former names)
 * is an `identifiers` row: see `./identifiers`. Callers pass the handle from
 * `requireUnlocked()`.
 *
 * A vault holds one profile for each person of the household, up to
 * `MAX_PROFILES`. Which of them a session works on is not stored here or
 * anywhere on disk (`src/lib/profile/active.ts`).
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import type { ProfileVault } from '@/lib/profile/scope'
import { MAX_PROFILES, type Address, type ProfileName } from '@/lib/profile/types'
import type { UnlockedVault } from '@/lib/vault'
import { isSealedValueError } from '@/lib/vault/core'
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
import { removeDoneActions } from './one-off-actions'
import { removeAllRequests } from './requests'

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

/** Thrown by `createProfile` when the vault's first profile is saved and it already has one. */
export class ProfileExistsError extends Error {
  constructor() {
    super('A profile already exists')
    this.name = 'ProfileExistsError'
  }
}

/** Thrown by `createProfile` when the vault already holds `MAX_PROFILES` people. */
export class ProfileLimitError extends Error {
  constructor() {
    super(`A vault holds at most ${MAX_PROFILES} people`)
    this.name = 'ProfileLimitError'
  }
}

/**
 * Thrown by `createProfile` when another person is added and the vault does
 * not hold the number of people the page that adds them read.
 */
export class ProfilesChangedError extends Error {
  constructor() {
    super('The people in this vault changed while this one was being added')
    this.name = 'ProfilesChangedError'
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

/** The order people are listed in: as they were created. The first is the one a session starts with. */
const ORDER = 'ORDER BY created_at, rowid'

function firstRow(): ProfileRow | undefined {
  return getDb().get<ProfileRow>(`SELECT ${COLUMNS} FROM profiles ${ORDER} LIMIT 1`)
}

/**
 * Whether any profile has been saved. Needs no key, so it can be asked
 * before deciding where to send someone. Call only when a vault exists:
 * it opens the database.
 */
export function profileExists(): boolean {
  return getDb().get('SELECT 1 AS found FROM profiles LIMIT 1') !== undefined
}

/** How many people the vault holds. Needs no key. */
export function countProfiles(): number {
  return getDb().get<{ held: number }>('SELECT COUNT(*) AS held FROM profiles')?.held ?? 0
}

/**
 * The first profile that was created, or `null` when none has been saved
 * yet: the person a session works on until another is chosen.
 */
export async function getFirstProfile(vault: UnlockedVault): Promise<Profile | null> {
  const row = firstRow()
  return row ? toProfile(vault, row) : null
}

/**
 * Everyone in the vault, in the order they were created.
 *
 * This reads across people on purpose. It is for the header's list of who
 * can be switched to, the dashboard's "Everyone" and Settings; a page that
 * shows one person's data asks for the active profile instead
 * (`src/lib/profile/guard.ts`).
 */
export async function listProfiles(vault: UnlockedVault): Promise<Profile[]> {
  const rows = getDb().all<ProfileRow>(`SELECT ${COLUMNS} FROM profiles ${ORDER}`)
  return Promise.all(rows.map((row) => toProfile(vault, row)))
}

/** A person as the lists name them. */
export interface PersonListing {
  id: string
  /** Country and region, for example `AU-QLD`. Readable in the file. */
  jurisdiction: string
  /** `null` when the sealed name of this row does not open (show `UNREADABLE_NAME`). */
  firstName: string | null
}

/**
 * Everyone in the vault by first name, in the order they were created, for
 * the header's list, Settings and the dashboard's "Everyone".
 *
 * Unlike `listProfiles`, one stored name that does not open does not fail
 * the list: that person is listed with no name, and everyone else as
 * usual. Every screen behind the vault shows this list, so one damaged row
 * must not take all of them down. Any other fault is still thrown.
 */
export async function listPeople(vault: UnlockedVault): Promise<PersonListing[]> {
  const rows = getDb().all<ProfileRow>(`SELECT ${COLUMNS} FROM profiles ${ORDER}`)
  return Promise.all(
    rows.map(async (row) => {
      const opened = await openable(vault, row)
      return { id: row.id, jurisdiction: row.jurisdiction, firstName: opened?.firstName ?? null }
    })
  )
}

/** The profile of a row, or `null` when its sealed name does not open. */
async function openable(vault: UnlockedVault, row: ProfileRow): Promise<Profile | null> {
  try {
    return await toProfile(vault, row)
  } catch (error) {
    if (isSealedValueError(error)) return null
    throw error
  }
}

/**
 * Who a profile ID, or the first profile created, is: for the guard, which
 * must know who the session works on even when their name cannot be read.
 *
 * @param id a profile ID, or `null` for the first profile created
 * @returns `null` when there is no such profile; otherwise its ID, and its
 *   profile or `null` when the sealed name does not open
 */
export async function findPerson(
  vault: UnlockedVault,
  id: string | null
): Promise<{ id: string; profile: Profile | null } | null> {
  const row = id === null ? firstRow() : getDb().get<ProfileRow>(`SELECT ${COLUMNS} FROM profiles WHERE id = ?`, id)
  return row ? { id: row.id, profile: await openable(vault, row) } : null
}

/** One profile by ID, or `null`. */
export async function getProfileById(vault: UnlockedVault, id: string): Promise<Profile | null> {
  const row = getDb().get<ProfileRow>(`SELECT ${COLUMNS} FROM profiles WHERE id = ?`, id)
  return row ? toProfile(vault, row) : null
}

/**
 * Creates a profile with all its identifiers, in one transaction:
 * everything is written or nothing is.
 *
 * Without `options` it is the vault's first profile (the first run).
 * With `options.after` it is another person, added to a vault that the
 * page read as holding that many people. Either way the number of people
 * is looked at again inside the transaction, so of two saves started
 * together (a button pressed twice, two tabs) only one creates a profile.
 *
 * @throws ProfileExistsError the first profile, and the vault already has one
 * @throws ProfilesChangedError another person, and the vault does not hold
 *   `options.after` people (none at all included)
 * @throws ProfileLimitError another person, and the vault is full
 * @throws Error when a list is over its limit or the emails do not hold
 *   exactly one contact mailbox
 */
export async function createProfile(
  vault: UnlockedVault,
  input: NewProfile,
  options?: { /** How many people the vault held when the page that adds this one read it. */ after: number }
): Promise<Profile> {
  /** Throws when the vault is not as this save expects it. */
  const checkRoom = () => {
    const held = countProfiles()
    if (!options) {
      if (held > 0) throw new ProfileExistsError()
      return
    }
    if (held === 0 || held !== options.after) throw new ProfilesChangedError()
    if (held >= MAX_PROFILES) throw new ProfileLimitError()
  }

  const drafts: Array<[IdentifierKind, IdentifierDraft[]]> = [
    ['email', emailDrafts(input.emails)],
    ['phone', phoneDrafts(input.phones)],
    ['address', addressDrafts(input.addresses)],
    ['former_name', formerNameDrafts(input.formerNames)],
  ]
  for (const [kind, list] of drafts) checkDrafts(kind, list)
  checkRoom()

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
    checkRoom()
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

/**
 * Removes one person from the vault for good: their profile, every detail,
 * every request with its history (sent ones included), and their record of
 * one-off actions. One transaction: all of it goes, or none of it.
 *
 * - The last person is never removed. A vault without a profile is what
 *   "Delete everything" is for. The count is taken inside the transaction,
 *   so two removals made together cannot empty the vault between them.
 * - Whose rows go is the handle's profile and nothing else: every statement
 *   carries that one ID.
 * - What is removed is overwritten in the file (`secure_delete`, set when
 *   the database is opened), not just marked as free.
 *
 * Whether the person asking may do this (they typed the first name) is the
 * caller's to check: `src/lib/profile/remove.ts`.
 *
 * @returns `removed`, or why not: `last` (the only person left) or
 *   `not_found` (already gone)
 */
export function removeProfile(scope: ProfileVault): 'removed' | 'last' | 'not_found' {
  const db = getDb()
  return db.transaction(() => {
    if (!db.get('SELECT 1 AS found FROM profiles WHERE id = ?', scope.profileId)) return 'not_found'
    if (countProfiles() <= 1) return 'last'
    removeAllRequests(scope)
    removeDoneActions(scope)
    db.run('DELETE FROM identifiers WHERE profile_id = ?', scope.profileId)
    db.run('DELETE FROM profiles WHERE id = ?', scope.profileId)
    return 'removed'
  })
}
