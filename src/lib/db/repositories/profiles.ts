/**
 * Profiles: who the requests are for.
 *
 * Plaintext columns: `jurisdiction` (for example `AU-QLD`) and flags.
 * Sealed: the name. Callers pass the handle from `requireUnlocked()`.
 *
 * M1 keeps a single profile; household profiles arrive later.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import type { UnlockedVault } from '@/lib/vault'

/** The sealed part of a profile row. */
interface ProfileSecret {
  firstName: string
  lastName: string
}

/** The sealed part of an identifier row. */
interface IdentifierSecret {
  value: string
}

interface ProfileRow {
  id: string
  jurisdiction: string
  sealed: string
  onboarding_completed: number
  created_at: string
  updated_at: string
}

export interface Profile {
  id: string
  /** Country and region, for example `AU-QLD`. */
  jurisdiction: string
  firstName: string
  lastName: string
  onboardingCompleted: boolean
  createdAt: string
  updatedAt: string
}

export interface MinimalProfileInput {
  firstName: string
  lastName: string
  /** The mailbox requests are sent from and replies come to. */
  email: string
  jurisdiction: string
}

const COLUMNS = 'id, jurisdiction, sealed, onboarding_completed, created_at, updated_at'

async function toProfile(vault: UnlockedVault, row: ProfileRow): Promise<Profile> {
  const secret = await vault.open<ProfileSecret>('profiles', row.id, row.sealed)
  return {
    id: row.id,
    jurisdiction: row.jurisdiction,
    firstName: secret.firstName,
    lastName: secret.lastName,
    onboardingCompleted: row.onboarding_completed === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function firstRow(): ProfileRow | undefined {
  return getDb().get<ProfileRow>(
    `SELECT ${COLUMNS} FROM profiles ORDER BY created_at, id LIMIT 1`
  )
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
 * Creates the profile, or updates it when one exists, together with its
 * contact email (one `identifiers` row of kind `email` marked as the
 * contact mailbox). Both rows are written in one transaction.
 */
export async function saveMinimalProfile(
  vault: UnlockedVault,
  input: MinimalProfileInput
): Promise<Profile> {
  const existing = firstRow()
  const profileId = existing?.id ?? randomUUID()
  const mailbox = existing
    ? getDb().get<{ id: string }>(
        `SELECT id FROM identifiers
          WHERE profile_id = ? AND kind = 'email' AND is_contact_mailbox = 1
          ORDER BY created_at, id LIMIT 1`,
        profileId
      )
    : undefined
  const identifierId = mailbox?.id ?? randomUUID()

  // Seal first: sealing is asynchronous, the transaction is not.
  const name: ProfileSecret = { firstName: input.firstName, lastName: input.lastName }
  const email: IdentifierSecret = { value: input.email }
  const sealedName = await vault.seal('profiles', profileId, name)
  const sealedEmail = await vault.seal('identifiers', identifierId, email)
  const now = new Date().toISOString()

  const db = getDb()
  db.transaction(() => {
    if (existing) {
      db.run(
        'UPDATE profiles SET jurisdiction = ?, sealed = ?, updated_at = ? WHERE id = ?',
        input.jurisdiction,
        sealedName,
        now,
        profileId
      )
    } else {
      db.run(
        `INSERT INTO profiles (id, jurisdiction, sealed, onboarding_completed, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`,
        profileId,
        input.jurisdiction,
        sealedName,
        now,
        now
      )
    }

    if (mailbox) {
      db.run('UPDATE identifiers SET sealed = ?, updated_at = ? WHERE id = ?', sealedEmail, now, identifierId)
    } else {
      db.run(
        `INSERT INTO identifiers (id, profile_id, kind, sealed, is_contact_mailbox, created_at, updated_at)
         VALUES (?, ?, 'email', ?, 1, ?, ?)`,
        identifierId,
        profileId,
        sealedEmail,
        now,
        now
      )
    }
  })

  return {
    id: profileId,
    jurisdiction: input.jurisdiction,
    firstName: input.firstName,
    lastName: input.lastName,
    onboardingCompleted: true,
    createdAt: existing?.created_at ?? now,
    updatedAt: now,
  }
}
