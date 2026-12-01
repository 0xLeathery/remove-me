/**
 * Requests: one letter, or one submission of a broker's own web form.
 *
 * Plaintext columns say what kind of request it is and where it stands:
 * broker, kind, channel, status, reference code, template, sent and due
 * dates. The letter itself (recipient, subject, body, which identifiers it
 * discloses) is sealed.
 *
 * `sent_at` and `due_at` are calendar dates (`YYYY-MM-DD`). Whether a
 * request is overdue is worked out when a page is rendered
 * (`src/lib/requests/due.ts`) and is never stored.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import type { UnlockedVault } from '@/lib/vault'
import { insertRequestEvent } from './request-events'

export const REQUEST_STATUSES = [
  'draft',
  'sent',
  'acknowledged',
  'action_required',
  'completed',
  'refused',
  'closed',
  'escalated',
] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]

/**
 * The sealed part of a request: a snapshot of what was (or will be) sent.
 *
 * A web-form request has no letter: `subject` and `body` are empty, and
 * `recipient.formUrl` is the form the person fills in themselves. For a
 * correction it keeps `correction`, the text the person copies into the form.
 */
export interface RequestLetter {
  recipient: {
    name: string
    /** Present for the post channel. */
    postalAddress?: string
    /** Present for the email channel. */
    email?: string
    /** Present for the web-form channel. */
    formUrl?: string
  }
  subject: string
  body: string
  /**
   * The body exactly as the template wrote it, to tell whether the person
   * has changed the wording since. Absent on requests made before this was
   * recorded, and on web-form requests.
   */
  templateBody?: string
  /**
   * A correction made through a web form: what is wrong and what it should
   * say, in the person's words. Absent on a letter, whose body holds it.
   */
  correction?: string
  /**
   * IDs of the `identifiers` rows whose values the request discloses. The
   * name is always disclosed too; it is on the profile row and has no ID.
   */
  identifierIds: string[]
  /** The response time the letter states, used for the due date. */
  responseDays: number
}

interface RequestRow {
  id: string
  profile_id: string
  broker_slug: string
  kind: string
  legal_basis: string
  channel: string
  status: RequestStatus
  ref_token: string
  template_id: string
  template_version: number
  sealed: string
  sent_at: string | null
  due_at: string | null
  created_at: string
  updated_at: string
}

export interface RequestRecord {
  id: string
  profileId: string
  brokerSlug: string
  kind: string
  legalBasis: string
  channel: string
  status: RequestStatus
  refToken: string
  templateId: string
  templateVersion: number
  letter: RequestLetter
  sentAt: string | null
  dueAt: string | null
  createdAt: string
  updatedAt: string
}

/** A request without its sealed content, for lists. */
export interface RequestSummary {
  id: string
  brokerSlug: string
  brokerName: string
  kind: string
  channel: string
  status: RequestStatus
  refToken: string
  sentAt: string | null
  dueAt: string | null
  createdAt: string
}

export interface NewRequest {
  profileId: string
  brokerSlug: string
  kind: string
  legalBasis: string
  channel: string
  refToken: string
  templateId: string
  templateVersion: number
  letter: RequestLetter
}

const COLUMNS = `id, profile_id, broker_slug, kind, legal_basis, channel, status, ref_token,
  template_id, template_version, sealed, sent_at, due_at, created_at, updated_at`

function getRow(id: string): RequestRow | undefined {
  return getDb().get<RequestRow>(`SELECT ${COLUMNS} FROM requests WHERE id = ?`, id)
}

async function toRecord(vault: UnlockedVault, row: RequestRow): Promise<RequestRecord> {
  return {
    id: row.id,
    profileId: row.profile_id,
    brokerSlug: row.broker_slug,
    kind: row.kind,
    legalBasis: row.legal_basis,
    channel: row.channel,
    status: row.status,
    refToken: row.ref_token,
    templateId: row.template_id,
    templateVersion: row.template_version,
    letter: await vault.open<RequestLetter>('requests', row.id, row.sealed),
    sentAt: row.sent_at,
    dueAt: row.due_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Whether a reference code is already taken. */
export function refTokenExists(refToken: string): boolean {
  return getDb().get('SELECT 1 AS found FROM requests WHERE ref_token = ?', refToken) !== undefined
}

function insertDraft(id: string, input: NewRequest, sealed: string, now: string): void {
  const db = getDb()
  db.run(
    `INSERT INTO requests
       (id, profile_id, broker_slug, kind, legal_basis, channel, status, ref_token,
        template_id, template_version, sealed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
    id,
    input.profileId,
    input.brokerSlug,
    input.kind,
    input.legalBasis,
    input.channel,
    input.refToken,
    input.templateId,
    input.templateVersion,
    sealed,
    now,
    now
  )
  insertRequestEvent({ id: randomUUID(), requestId: id, type: 'created', occurredAt: now, sealed: null })
}

/**
 * Stores a new draft and its `created` event.
 * @throws when the reference code is already used, or the profile or broker does not exist
 */
export async function createRequest(vault: UnlockedVault, input: NewRequest): Promise<RequestRecord> {
  const id = randomUUID()
  const sealed = await vault.seal('requests', id, input.letter)
  const now = new Date().toISOString()

  getDb().transaction(() => insertDraft(id, input, sealed, now))

  return {
    id,
    profileId: input.profileId,
    brokerSlug: input.brokerSlug,
    kind: input.kind,
    legalBasis: input.legalBasis,
    channel: input.channel,
    status: 'draft',
    refToken: input.refToken,
    templateId: input.templateId,
    templateVersion: input.templateVersion,
    letter: input.letter,
    sentAt: null,
    dueAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

/** The ID of this profile's open draft for a broker and kind (the oldest, if several), or `null`. */
export function findOpenDraft(profileId: string, brokerSlug: string, kind: string): string | null {
  const row = getDb().get<{ id: string }>(
    `SELECT id FROM requests
      WHERE profile_id = ? AND broker_slug = ? AND kind = ? AND status = 'draft'
      ORDER BY created_at, rowid LIMIT 1`,
    profileId,
    brokerSlug,
    kind
  )
  return row?.id ?? null
}

/**
 * Stores a new draft unless the profile already has an open draft for the
 * same broker and kind, in which case that one is given back and nothing is
 * written. The look and the write are one transaction, so of two calls made
 * together only one creates a draft.
 *
 * @throws when the reference code is already used, or the profile or broker does not exist
 */
export async function createDraftOnce(
  vault: UnlockedVault,
  input: NewRequest
): Promise<{ id: string; created: boolean }> {
  const existing = findOpenDraft(input.profileId, input.brokerSlug, input.kind)
  if (existing) return { id: existing, created: false }

  // Seal first: sealing is asynchronous, the transaction is not.
  const id = randomUUID()
  const sealed = await vault.seal('requests', id, input.letter)
  const now = new Date().toISOString()

  return getDb().transaction(() => {
    // Sealing yielded to other requests: look again before writing.
    const raced = findOpenDraft(input.profileId, input.brokerSlug, input.kind)
    if (raced) return { id: raced, created: false }
    insertDraft(id, input, sealed, now)
    return { id, created: true }
  })
}

/**
 * Removes a draft and its history for good. Only a draft: a request that
 * has been sent is a record and stays.
 *
 * @returns false when the request does not exist or is no longer a draft
 */
export function discardDraft(id: string): boolean {
  const db = getDb()
  return db.transaction(() => {
    const row = db.get<{ status: RequestStatus }>('SELECT status FROM requests WHERE id = ?', id)
    if (!row || row.status !== 'draft') return false
    db.run('DELETE FROM request_events WHERE request_id = ?', id)
    return db.run("DELETE FROM requests WHERE id = ? AND status = 'draft'", id).changes === 1
  })
}

/** One request with its letter, or `null`. */
export async function getRequest(vault: UnlockedVault, id: string): Promise<RequestRecord | null> {
  const row = getRow(id)
  return row ? toRecord(vault, row) : null
}

/** Every request, newest first, without sealed content. */
export function listRequestSummaries(): RequestSummary[] {
  const rows = getDb().all<{
    id: string
    broker_slug: string
    broker_name: string | null
    kind: string
    channel: string
    status: RequestStatus
    ref_token: string
    sent_at: string | null
    due_at: string | null
    created_at: string
  }>(
    `SELECT r.id, r.broker_slug, json_extract(b.data, '$.name') AS broker_name, r.kind, r.channel,
            r.status, r.ref_token, r.sent_at, r.due_at, r.created_at
       FROM requests r JOIN brokers b ON b.slug = r.broker_slug
      ORDER BY r.created_at DESC, r.rowid DESC`
  )
  return rows.map((row) => ({
    id: row.id,
    brokerSlug: row.broker_slug,
    brokerName: row.broker_name ?? row.broker_slug,
    kind: row.kind,
    channel: row.channel,
    status: row.status,
    refToken: row.ref_token,
    sentAt: row.sent_at,
    dueAt: row.due_at,
    createdAt: row.created_at,
  }))
}

/**
 * Replaces the subject and body of a draft letter.
 * @returns false when the request does not exist, is no longer a draft, or
 *   is a web-form request (which has no letter)
 */
export async function saveDraftLetter(
  vault: UnlockedVault,
  id: string,
  wording: { subject: string; body: string }
): Promise<boolean> {
  const row = getRow(id)
  if (!row || row.status !== 'draft' || row.channel === 'web_form') return false

  const letter = await vault.open<RequestLetter>('requests', row.id, row.sealed)
  const sealed = await vault.seal('requests', row.id, { ...letter, ...wording })
  const result = getDb().run(
    "UPDATE requests SET sealed = ?, updated_at = ? WHERE id = ? AND status = 'draft'",
    sealed,
    new Date().toISOString(),
    id
  )
  return result.changes === 1
}

/**
 * Moves a draft to `sent`, with its sent and due dates, the final wording
 * (when given) and a `sent` event, in one transaction.
 * @returns false when the request does not exist or is no longer a draft
 */
export async function markRequestSent(
  vault: UnlockedVault,
  id: string,
  input: { sentAt: string; dueAt: string; subject?: string; body?: string }
): Promise<boolean> {
  const row = getRow(id)
  if (!row || row.status !== 'draft') return false

  const letter = await vault.open<RequestLetter>('requests', row.id, row.sealed)
  const sealed = await vault.seal('requests', row.id, {
    ...letter,
    subject: input.subject ?? letter.subject,
    body: input.body ?? letter.body,
  })

  const db = getDb()
  return db.transaction(() => {
    const result = db.run(
      `UPDATE requests
          SET status = 'sent', sent_at = ?, due_at = ?, sealed = ?, updated_at = ?
        WHERE id = ? AND status = 'draft'`,
      input.sentAt,
      input.dueAt,
      sealed,
      new Date().toISOString(),
      id
    )
    if (result.changes !== 1) return false
    insertRequestEvent({
      id: randomUUID(),
      requestId: id,
      type: 'sent',
      occurredAt: input.sentAt,
      sealed: null,
    })
    return true
  })
}
