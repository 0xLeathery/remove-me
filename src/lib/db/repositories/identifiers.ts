/**
 * Identifiers: the details a broker may hold a person under. One row each:
 * an email address, a phone number, a postal address or a former name.
 *
 * Plaintext columns: the kind, the contact-mailbox flag and the position in
 * the person's list. Sealed: the detail itself, as
 *
 *   email, phone, former_name   { value }
 *   address                     { value, address }   (value is the address on one line)
 *
 * A row keeps its ID when it is edited, so a request that recorded which
 * identifiers it disclosed (`RequestLetter.identifierIds`) still points at
 * the same detail afterwards. Callers pass the handle from `requireUnlocked()`.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import { addressOneLine } from '@/lib/profile/format'
import { PROFILE_LIMITS, type Address } from '@/lib/profile/types'
import type { UnlockedVault } from '@/lib/vault'

export type IdentifierKind = 'email' | 'phone' | 'address' | 'former_name'

interface IdentifierCommon {
  id: string
  profileId: string
  /**
   * The detail as one line of text: the email address, the phone number in
   * E.164 (`+61491570156`), the former name, or the address on one line.
   */
  value: string
  /** True for the one email address requests are sent from and replies come to. */
  isContactMailbox: boolean
}

export type EmailIdentifier = IdentifierCommon & { kind: 'email' }
export type PhoneIdentifier = IdentifierCommon & { kind: 'phone' }
export type FormerNameIdentifier = IdentifierCommon & { kind: 'former_name' }
export type AddressIdentifier = IdentifierCommon & { kind: 'address'; address: Address }

export type Identifier = EmailIdentifier | PhoneIdentifier | AddressIdentifier | FormerNameIdentifier

/** A profile's identifiers, each kind in the person's own order. */
export interface ProfileDetails {
  emails: EmailIdentifier[]
  phones: PhoneIdentifier[]
  addresses: AddressIdentifier[]
  formerNames: FormerNameIdentifier[]
}

/** Email addresses to store. `id` is set for a row that already exists. */
export interface EmailInput {
  id?: string
  address: string
  isContact: boolean
}

/** Phone numbers to store, already in E.164. */
export interface PhoneInput {
  id?: string
  number: string
}

export type AddressInput = Address & { id?: string }

export interface FormerNameInput {
  id?: string
  name: string
}

/** The sealed part of an identifier row. */
interface IdentifierSecret {
  value: string
  address?: Address
}

interface IdentifierRow {
  id: string
  profile_id: string
  kind: IdentifierKind
  sealed: string
  is_contact_mailbox: number
}

/** One identifier ready to be sealed and written. Internal to the repositories. */
export interface IdentifierDraft {
  id?: string
  secret: IdentifierSecret
  isContactMailbox: boolean
}

/** A drafted identifier with its row ID and sealed content. Internal to the repositories. */
export interface SealedIdentifier {
  id: string
  kind: IdentifierKind
  sealed: string
  isContactMailbox: boolean
  position: number
  secret: IdentifierSecret
}

const COLUMNS = 'id, profile_id, kind, sealed, is_contact_mailbox'
const ORDER = 'ORDER BY position, created_at, id'

const LIMITS: Record<IdentifierKind, { max: number; what: string }> = {
  email: { max: PROFILE_LIMITS.emails, what: 'email addresses' },
  phone: { max: PROFILE_LIMITS.phones, what: 'phone numbers' },
  address: { max: PROFILE_LIMITS.addresses, what: 'addresses' },
  former_name: { max: PROFILE_LIMITS.formerNames, what: 'former names' },
}

function build(row: IdentifierRow, secret: IdentifierSecret): Identifier {
  const common: IdentifierCommon = {
    id: row.id,
    profileId: row.profile_id,
    value: secret.value,
    isContactMailbox: row.is_contact_mailbox === 1,
  }
  if (row.kind === 'address') {
    if (!secret.address) throw new Error('An address row holds no address')
    return { ...common, kind: 'address', address: secret.address }
  }
  return { ...common, kind: row.kind }
}

async function toIdentifier(vault: UnlockedVault, row: IdentifierRow): Promise<Identifier> {
  return build(row, await vault.open<IdentifierSecret>('identifiers', row.id, row.sealed))
}

/** Every identifier of a profile: each kind in the person's order. Pass `kind` for one kind only. */
export async function listIdentifiers(
  vault: UnlockedVault,
  profileId: string,
  kind?: IdentifierKind
): Promise<Identifier[]> {
  const rows = kind
    ? getDb().all<IdentifierRow>(
        `SELECT ${COLUMNS} FROM identifiers WHERE profile_id = ? AND kind = ? ${ORDER}`,
        profileId,
        kind
      )
    : getDb().all<IdentifierRow>(`SELECT ${COLUMNS} FROM identifiers WHERE profile_id = ? ${ORDER}`, profileId)
  return Promise.all(rows.map((row) => toIdentifier(vault, row)))
}

/** A profile's identifiers grouped by kind, for a screen that shows them all. */
export async function listProfileDetails(vault: UnlockedVault, profileId: string): Promise<ProfileDetails> {
  const all = await listIdentifiers(vault, profileId)
  return {
    emails: all.filter((item): item is EmailIdentifier => item.kind === 'email'),
    phones: all.filter((item): item is PhoneIdentifier => item.kind === 'phone'),
    addresses: all.filter((item): item is AddressIdentifier => item.kind === 'address'),
    formerNames: all.filter((item): item is FormerNameIdentifier => item.kind === 'former_name'),
  }
}

/**
 * The identifiers with these IDs, in the order asked. IDs that are not this
 * profile's (or no longer exist) are left out.
 */
export async function getIdentifiersByIds(
  vault: UnlockedVault,
  profileId: string,
  ids: readonly string[]
): Promise<Identifier[]> {
  const found: Identifier[] = []
  for (const id of ids) {
    const row = getDb().get<IdentifierRow>(
      `SELECT ${COLUMNS} FROM identifiers WHERE id = ? AND profile_id = ?`,
      id,
      profileId
    )
    if (row) found.push(await toIdentifier(vault, row))
  }
  return found
}

/** The profile's contact email, or `null` when none is saved. */
export async function getContactMailbox(
  vault: UnlockedVault,
  profileId: string
): Promise<EmailIdentifier | null> {
  const row = getDb().get<IdentifierRow>(
    `SELECT ${COLUMNS} FROM identifiers
      WHERE profile_id = ? AND kind = 'email' AND is_contact_mailbox = 1
      ${ORDER} LIMIT 1`,
    profileId
  )
  if (!row) return null
  const identifier = await toIdentifier(vault, row)
  return identifier.kind === 'email' ? identifier : null
}

export function emailDrafts(emails: readonly EmailInput[]): IdentifierDraft[] {
  return emails.map((email) => ({
    id: email.id,
    secret: { value: email.address },
    isContactMailbox: email.isContact,
  }))
}

export function phoneDrafts(phones: readonly PhoneInput[]): IdentifierDraft[] {
  return phones.map((phone) => ({ id: phone.id, secret: { value: phone.number }, isContactMailbox: false }))
}

export function addressDrafts(addresses: readonly AddressInput[]): IdentifierDraft[] {
  return addresses.map(({ id, ...address }) => ({
    id,
    secret: { value: addressOneLine(address), address },
    isContactMailbox: false,
  }))
}

export function formerNameDrafts(names: readonly FormerNameInput[]): IdentifierDraft[] {
  return names.map((entry) => ({ id: entry.id, secret: { value: entry.name }, isContactMailbox: false }))
}

/**
 * Checks one kind's list against the rules that hold whatever the caller
 * validated: the limit, and exactly one contact mailbox among the emails.
 *
 * @throws Error naming the rule broken
 */
export function checkDrafts(kind: IdentifierKind, drafts: readonly IdentifierDraft[]): void {
  const limit = LIMITS[kind]
  if (drafts.length > limit.max) throw new Error(`A profile holds at most ${limit.max} ${limit.what}`)
  if (kind === 'email' && drafts.filter((draft) => draft.isContactMailbox).length !== 1) {
    throw new Error('A profile needs exactly one contact mailbox among its email addresses')
  }
}

/**
 * Gives each draft its row ID (its own when it names one of `knownIds`,
 * otherwise a new one) and seals it for that row.
 */
export async function sealDrafts(
  vault: UnlockedVault,
  kind: IdentifierKind,
  drafts: readonly IdentifierDraft[],
  knownIds: ReadonlySet<string>
): Promise<SealedIdentifier[]> {
  const used = new Set<string>()
  const sealed: SealedIdentifier[] = []
  for (const [position, draft] of drafts.entries()) {
    const keep = draft.id !== undefined && knownIds.has(draft.id) && !used.has(draft.id)
    const id = keep ? (draft.id as string) : randomUUID()
    used.add(id)
    sealed.push({
      id,
      kind,
      sealed: await vault.seal('identifiers', id, draft.secret),
      isContactMailbox: kind === 'email' && draft.isContactMailbox,
      position,
      secret: draft.secret,
    })
  }
  return sealed
}

/** Writes sealed identifiers for a profile. Call inside a transaction. */
export function writeIdentifiers(profileId: string, rows: readonly SealedIdentifier[], now: string): void {
  const db = getDb()
  for (const row of rows) {
    db.run(
      `INSERT INTO identifiers (id, profile_id, kind, sealed, is_contact_mailbox, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         sealed = excluded.sealed,
         is_contact_mailbox = excluded.is_contact_mailbox,
         position = excluded.position,
         updated_at = excluded.updated_at`,
      row.id,
      profileId,
      row.kind,
      row.sealed,
      row.isContactMailbox ? 1 : 0,
      row.position,
      now,
      now
    )
  }
}

function idsOfKind(profileId: string, kind: IdentifierKind): string[] {
  return getDb()
    .all<{ id: string }>('SELECT id FROM identifiers WHERE profile_id = ? AND kind = ?', profileId, kind)
    .map((row) => row.id)
}

/**
 * Makes one kind's rows match `drafts`: rows named by ID are updated in
 * place, new ones are added, the rest of that kind are removed. All in one
 * transaction; other kinds are not touched.
 */
async function replaceKind(
  vault: UnlockedVault,
  profileId: string,
  kind: IdentifierKind,
  drafts: readonly IdentifierDraft[]
): Promise<Identifier[]> {
  checkDrafts(kind, drafts)

  // Seal first: sealing is asynchronous, the transaction is not.
  const rows = await sealDrafts(vault, kind, drafts, new Set(idsOfKind(profileId, kind)))
  const kept = new Set(rows.map((row) => row.id))
  const now = new Date().toISOString()

  const db = getDb()
  db.transaction(() => {
    if (!db.get('SELECT 1 AS found FROM profiles WHERE id = ?', profileId)) {
      throw new Error('There is no such profile')
    }
    // Read again inside the transaction: whatever is there now and is not
    // in the new list goes, so the list can never exceed its limit.
    for (const id of idsOfKind(profileId, kind)) {
      if (!kept.has(id)) db.run('DELETE FROM identifiers WHERE id = ?', id)
    }
    writeIdentifiers(profileId, rows, now)
    db.run('UPDATE profiles SET updated_at = ? WHERE id = ?', now, profileId)
  })

  return rows.map((row) =>
    build(
      { id: row.id, profile_id: profileId, kind, sealed: row.sealed, is_contact_mailbox: row.isContactMailbox ? 1 : 0 },
      row.secret
    )
  )
}

/**
 * Replaces the profile's email addresses. Exactly one must be the contact
 * mailbox.
 *
 * @throws Error when the list breaks that rule or the limit, or the profile does not exist
 */
export async function replaceEmails(
  vault: UnlockedVault,
  profileId: string,
  emails: readonly EmailInput[]
): Promise<EmailIdentifier[]> {
  return (await replaceKind(vault, profileId, 'email', emailDrafts(emails))) as EmailIdentifier[]
}

/** Replaces the profile's phone numbers (E.164). An empty list removes them all. */
export async function replacePhones(
  vault: UnlockedVault,
  profileId: string,
  phones: readonly PhoneInput[]
): Promise<PhoneIdentifier[]> {
  return (await replaceKind(vault, profileId, 'phone', phoneDrafts(phones))) as PhoneIdentifier[]
}

/** Replaces the profile's addresses. An empty list removes them all. */
export async function replaceAddresses(
  vault: UnlockedVault,
  profileId: string,
  addresses: readonly AddressInput[]
): Promise<AddressIdentifier[]> {
  return (await replaceKind(vault, profileId, 'address', addressDrafts(addresses))) as AddressIdentifier[]
}

/** Replaces the profile's former names. An empty list removes them all. */
export async function replaceFormerNames(
  vault: UnlockedVault,
  profileId: string,
  names: readonly FormerNameInput[]
): Promise<FormerNameIdentifier[]> {
  return (await replaceKind(vault, profileId, 'former_name', formerNameDrafts(names))) as FormerNameIdentifier[]
}
