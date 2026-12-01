/**
 * Identifiers: the details a broker may hold a person under (email, phone,
 * address, former name). The value is sealed; only the kind and the
 * contact-mailbox flag are plaintext.
 *
 * M1 writes one identifier, the contact email, through
 * `saveMinimalProfile` in `./profiles`.
 */
import 'server-only'
import { getDb } from '@/lib/db'
import type { UnlockedVault } from '@/lib/vault'

export type IdentifierKind = 'email' | 'phone' | 'address' | 'former_name'

interface IdentifierRow {
  id: string
  profile_id: string
  kind: IdentifierKind
  sealed: string
  is_contact_mailbox: number
}

export interface Identifier {
  id: string
  profileId: string
  kind: IdentifierKind
  value: string
  /** True for the email address requests are sent from. */
  isContactMailbox: boolean
}

const COLUMNS = 'id, profile_id, kind, sealed, is_contact_mailbox'

async function toIdentifier(vault: UnlockedVault, row: IdentifierRow): Promise<Identifier> {
  const secret = await vault.open<{ value: string }>('identifiers', row.id, row.sealed)
  return {
    id: row.id,
    profileId: row.profile_id,
    kind: row.kind,
    value: secret.value,
    isContactMailbox: row.is_contact_mailbox === 1,
  }
}

/** Every identifier of a profile, oldest first. */
export async function listIdentifiers(vault: UnlockedVault, profileId: string): Promise<Identifier[]> {
  const rows = getDb().all<IdentifierRow>(
    `SELECT ${COLUMNS} FROM identifiers WHERE profile_id = ? ORDER BY created_at, id`,
    profileId
  )
  return Promise.all(rows.map((row) => toIdentifier(vault, row)))
}

/** The profile's contact email, or `null` when none is saved. */
export async function getContactMailbox(
  vault: UnlockedVault,
  profileId: string
): Promise<Identifier | null> {
  const row = getDb().get<IdentifierRow>(
    `SELECT ${COLUMNS} FROM identifiers
      WHERE profile_id = ? AND kind = 'email' AND is_contact_mailbox = 1
      ORDER BY created_at, id LIMIT 1`,
    profileId
  )
  return row ? toIdentifier(vault, row) : null
}
