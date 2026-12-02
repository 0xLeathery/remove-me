/**
 * Requests: one letter, or one submission of a broker's own web form, and
 * what follows it (replies, a complaint to the organisation, a complaint
 * to the regulator).
 *
 * Plaintext columns say what kind of request it is and where it stands:
 * broker, kind, channel, status, reference code, template, sent and due
 * dates, and the dates of a complaint. The letter itself (recipient,
 * subject, body, which identifiers it discloses and what they said when it
 * was sent), the complaint and the outcome wanted are sealed.
 *
 * `sent_at`, `due_at`, `complaint_sent_at` and `complaint_due_at` are
 * calendar dates (`YYYY-MM-DD`). Whether anything is overdue is worked out
 * when a page is rendered (`src/lib/requests/due.ts`) and is never stored.
 *
 * **Every function here works on one person's requests.** It takes a
 * `ProfileVault` (`src/lib/profile/scope.ts`) and puts its profile ID into
 * the query, so another person's request is "not found" for a read and
 * unchanged by a write, whatever ID is asked for. The two exceptions are
 * `refTokenExists` (reference codes are unique across the vault) and
 * `listEveryoneSummaries` (the dashboard's "Everyone", which reads across
 * people on purpose and opens nothing sealed).
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import type { ProfileVault } from '@/lib/profile/scope'
import { insertRequestEvent, listEventHeads, listEveryoneEventHeads, type EventHead } from './request-events'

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

/** One detail a request gave the broker, as it was written at the time. */
export interface DisclosedDetail {
  /** `Name`, `Email`, `Former name`, `Other email`, `Phone` or `Address`. */
  label: string
  value: string
  /**
   * For an address in a letter written since M4: its first line, its
   * suburb, town or city, and its postcode, as the profile held them apart
   * when the letter was written. `value` is the same address on one line,
   * from which the first line cannot be told when it has a comma in it
   * ("Unit 3, 7 Wattle Lane"). Recording a letter as sent judges whether
   * the address is still in its text by these (`src/lib/requests/as-sent.ts`).
   * Absent on a record written before, and on a web form's list.
   */
  address?: { line1: string; locality: string; postcode?: string }
}

/**
 * A written complaint to the organisation about how it handled the
 * request. Kept with the request, sealed. It is a draft until the request
 * row has a `complaint_sent_at`.
 */
export interface RequestComplaint {
  /** The template that wrote it, for example `au-complaint`, and its version. */
  templateId: string
  templateVersion: number
  /** How it goes: by the request's own channel, or, for a web-form request, by email or post. */
  channel: 'email' | 'post'
  recipient: {
    name: string
    postalAddress?: string
    email?: string
  }
  subject: string
  body: string
  /** The body exactly as the template wrote it. */
  templateBody: string
  /** Why it is made: no answer came, or the answer did not resolve the request. */
  basis: 'no_response' | 'unsatisfactory'
  /** For `unsatisfactory`: why the answer does not resolve the request, in the person's words. */
  reason?: string
  /**
   * For `unsatisfactory`: how many replies from the organisation were on
   * the timeline when the complaint was written. The complaint answers the
   * last of them; once there are more it is out of date. Absent on
   * complaints written before this was counted.
   */
  repliesAnswered?: number
  /**
   * What the complaint disclosed: of the details it was written with (the
   * request's own record), those still in its text when it was recorded as
   * sent. Absent while it is a draft, and on complaints sent before this
   * was kept.
   */
  disclosed?: DisclosedDetail[]
  /** The response time the complaint states, used for its due date. */
  responseDays: number
}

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
   * For a correction: what is wrong and what it should say, in the
   * person's words. A web form has it here for the person to copy across.
   * A letter's body holds it too; it is kept here as well so the letter
   * can be written again from the template. Absent on letters drafted
   * before that.
   */
  correction?: string
  /**
   * IDs of the `identifiers` rows whose values the request discloses. The
   * name is always disclosed too; it is on the profile row and has no ID.
   */
  identifierIds: string[]
  /** The response time the letter states, used for the due date. */
  responseDays: number
  /**
   * What the request discloses, labels and values. For a letter: the list
   * the template was given when the letter was written, sealed with the
   * draft and kept when it is recorded as sent, so it is what the letter
   * carried. For a web form: the profile's values on the day the form was
   * recorded as submitted; absent while it is a draft. Absent, too, on
   * letters drafted and requests sent before this was recorded.
   */
  disclosed?: DisclosedDetail[]
  /** The complaint to the organisation, once one has been prepared. */
  complaint?: RequestComplaint
  /**
   * The outcome the person wants, as they wrote it for the regulator's
   * complaint form. Absent while it is still the default wording.
   */
  regulatorOutcome?: string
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
  complaint_sent_at: string | null
  complaint_due_at: string | null
  parent_request_id: string | null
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
  /** When the answer to the request itself is due. A complaint does not move it. */
  dueAt: string | null
  /** The day the complaint to the organisation was sent, and when its answer is due. */
  complaintSentAt: string | null
  complaintDueAt: string | null
  /**
   * The earlier request this one was prepared from, when it came from a
   * reminder to check a broker again. Always the same person's.
   */
  parentRequestId: string | null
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
  complaintSentAt: string | null
  complaintDueAt: string | null
  /** The kind and date of each event, in the order recorded. No notes. */
  events: EventHead[]
  createdAt: string
}

/** A new draft. Whose it is comes from the handle it is stored with, never from here. */
export interface NewRequest {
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
  template_id, template_version, sealed, sent_at, due_at, complaint_sent_at, complaint_due_at,
  parent_request_id, created_at, updated_at`

function getRow(scope: ProfileVault, id: string): RequestRow | undefined {
  return getDb().get<RequestRow>(
    `SELECT ${COLUMNS} FROM requests WHERE id = ? AND profile_id = ?`,
    id,
    scope.profileId
  )
}

async function toRecord(vault: ProfileVault, row: RequestRow): Promise<RequestRecord> {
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
    complaintSentAt: row.complaint_sent_at,
    complaintDueAt: row.complaint_due_at,
    parentRequestId: row.parent_request_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Whether a reference code is already taken, by anyone in the vault: a code is never used twice. */
export function refTokenExists(refToken: string): boolean {
  return getDb().get('SELECT 1 AS found FROM requests WHERE ref_token = ?', refToken) !== undefined
}

function insertDraft(
  profileId: string,
  id: string,
  input: NewRequest,
  sealed: string,
  now: string,
  parentRequestId: string | null
): void {
  const db = getDb()
  db.run(
    `INSERT INTO requests
       (id, profile_id, broker_slug, kind, legal_basis, channel, status, ref_token,
        template_id, template_version, sealed, parent_request_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
    id,
    profileId,
    input.brokerSlug,
    input.kind,
    input.legalBasis,
    input.channel,
    input.refToken,
    input.templateId,
    input.templateVersion,
    sealed,
    parentRequestId,
    now,
    now
  )
  insertRequestEvent({ id: randomUUID(), requestId: id, type: 'created', occurredAt: now, sealed: null })
}

/**
 * The earlier request a new draft is prepared from (a reminder to check a
 * broker again): the request as the caller read it and judged it, and the
 * event that goes on its history when the draft is made.
 */
export interface FollowedRequest {
  request: RequestAsRead
  event: { type: string; /** A date (`YYYY-MM-DD`). */ occurredAt: string }
}

/**
 * Thrown by `createDraftOnce` when the request a draft follows has changed
 * since it was read (or is not this profile's). Nothing was written.
 */
export class FollowedRequestChangedError extends Error {
  constructor() {
    super('The request this draft follows has changed since it was read')
    this.name = 'FollowedRequestChangedError'
  }
}

/** A timestamp for a row that was read with `updatedAt`: never the same again, so the change shows. */
function laterThan(updatedAt: string): string {
  const now = new Date().toISOString()
  return now <= updatedAt ? new Date(Date.parse(updatedAt) + 1).toISOString() : now
}

/**
 * **The one `UPDATE` of the `requests` table.** Writes only while the row
 * is this profile's and still has the state and the timestamp it was read
 * with. Call inside a transaction.
 *
 * @returns whether the row was written
 */
function updateIfUnchanged(
  scope: ProfileVault,
  current: RequestAsRead,
  sets: readonly string[],
  values: readonly (string | null)[]
): boolean {
  const result = getDb().run(
    `UPDATE requests SET ${sets.join(', ')}
      WHERE id = ? AND profile_id = ? AND status = ? AND updated_at = ?`,
    ...values,
    current.id,
    scope.profileId,
    current.status,
    current.updatedAt
  )
  return result.changes === 1
}

/** The ID of this profile's open draft for a broker and kind (the oldest, if several), or `null`. */
export function findOpenDraft(scope: ProfileVault, brokerSlug: string, kind: string): string | null {
  const row = getDb().get<{ id: string }>(
    `SELECT id FROM requests
      WHERE profile_id = ? AND broker_slug = ? AND kind = ? AND status = 'draft'
      ORDER BY created_at, rowid LIMIT 1`,
    scope.profileId,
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
 * With `follows`, the draft is linked to the earlier request it was
 * prepared from (`parent_request_id`), and that request gets the event, in
 * the same transaction and only while it is still as the caller read it:
 * of two such calls made together, one makes the draft and the other
 * finds it. When an open draft already exists it is given back as it is,
 * unlinked, and nothing is recorded here.
 *
 * @throws FollowedRequestChangedError when `follows.request` has changed
 *   since it was read; nothing is written
 * @throws when the reference code is already used, or the profile or broker does not exist
 */
export async function createDraftOnce(
  vault: ProfileVault,
  input: NewRequest,
  follows?: FollowedRequest
): Promise<{ id: string; created: boolean }> {
  const existing = findOpenDraft(vault, input.brokerSlug, input.kind)
  if (existing) return { id: existing, created: false }

  // Seal first: sealing is asynchronous, the transaction is not.
  const id = randomUUID()
  const sealed = await vault.seal('requests', id, input.letter)
  const now = new Date().toISOString()

  return getDb().transaction(() => {
    // Sealing yielded to other requests: look again before writing.
    const raced = findOpenDraft(vault, input.brokerSlug, input.kind)
    if (raced) return { id: raced, created: false }
    if (follows) {
      // The earlier request gets a new timestamp with its event, so a second caller that read it is refused.
      const touched = updateIfUnchanged(vault, follows.request, ['updated_at = ?'], [laterThan(follows.request.updatedAt)])
      if (!touched) throw new FollowedRequestChangedError()
    }
    insertDraft(vault.profileId, id, input, sealed, now, follows?.request.id ?? null)
    if (follows) {
      insertRequestEvent({
        id: randomUUID(),
        requestId: follows.request.id,
        type: follows.event.type,
        occurredAt: follows.event.occurredAt,
        sealed: null,
      })
    }
    return { id, created: true }
  })
}

/**
 * The requests of this profile that were prepared from the reminder on
 * one of its requests, oldest first: their IDs and reference codes. Empty
 * when none was, or when the draft has since been discarded.
 */
export function listFollowUps(scope: ProfileVault, id: string): { id: string; refToken: string }[] {
  return getDb()
    .all<{ id: string; ref_token: string }>(
      `SELECT id, ref_token FROM requests
        WHERE parent_request_id = ? AND profile_id = ?
        ORDER BY created_at, rowid`,
      id,
      scope.profileId
    )
    .map((row) => ({ id: row.id, refToken: row.ref_token }))
}

/**
 * Removes a draft and its history for good. Only a draft: a request that
 * has been sent is a record and stays.
 *
 * @returns false when this profile has no such request, or it is no longer a draft
 */
export function discardDraft(scope: ProfileVault, id: string): boolean {
  const db = getDb()
  return db.transaction(() => {
    const row = db.get<{ status: RequestStatus }>(
      'SELECT status FROM requests WHERE id = ? AND profile_id = ?',
      id,
      scope.profileId
    )
    if (!row || row.status !== 'draft') return false
    db.run('DELETE FROM request_events WHERE request_id = ?', id)
    return (
      db.run("DELETE FROM requests WHERE id = ? AND profile_id = ? AND status = 'draft'", id, scope.profileId)
        .changes === 1
    )
  })
}

/**
 * Removes every request of this profile, sent ones included, with their
 * history: part of removing a person from the vault. **Call it only inside
 * the transaction that removes the profile** (`removeProfile`); nothing
 * else may remove a request that was sent.
 *
 * The history goes first (the append-only rule on `request_events` stops
 * changes, not removal, as for a discarded draft). The requests go in one
 * statement, so a request and the earlier request it follows
 * (`parent_request_id`), which are always the same person's, go together.
 *
 * @returns how many requests were removed
 */
export function removeAllRequests(scope: ProfileVault): number {
  const db = getDb()
  db.run(
    'DELETE FROM request_events WHERE request_id IN (SELECT id FROM requests WHERE profile_id = ?)',
    scope.profileId
  )
  return db.run('DELETE FROM requests WHERE profile_id = ?', scope.profileId).changes
}

/** One of this profile's requests with its letter, or `null`. */
export async function getRequest(vault: ProfileVault, id: string): Promise<RequestRecord | null> {
  const row = getRow(vault, id)
  return row ? toRecord(vault, row) : null
}

interface SummaryRow {
  id: string
  profile_id: string
  broker_slug: string
  broker_name: string | null
  kind: string
  channel: string
  status: RequestStatus
  ref_token: string
  sent_at: string | null
  due_at: string | null
  complaint_sent_at: string | null
  complaint_due_at: string | null
  created_at: string
}

const SUMMARY_QUERY = `SELECT r.id, r.profile_id, r.broker_slug, json_extract(b.data, '$.name') AS broker_name, r.kind, r.channel,
            r.status, r.ref_token, r.sent_at, r.due_at, r.complaint_sent_at, r.complaint_due_at,
            r.created_at
       FROM requests r JOIN brokers b ON b.slug = r.broker_slug`

function toSummary(row: SummaryRow, events: EventHead[]): RequestSummary {
  return {
    id: row.id,
    brokerSlug: row.broker_slug,
    brokerName: row.broker_name ?? row.broker_slug,
    kind: row.kind,
    channel: row.channel,
    status: row.status,
    refToken: row.ref_token,
    sentAt: row.sent_at,
    dueAt: row.due_at,
    complaintSentAt: row.complaint_sent_at,
    complaintDueAt: row.complaint_due_at,
    events,
    createdAt: row.created_at,
  }
}

/** Event heads, gathered by request. */
function byRequest(heads: readonly (EventHead & { requestId: string })[]): Map<string, EventHead[]> {
  const events = new Map<string, EventHead[]>()
  for (const { requestId, ...head } of heads) {
    const list = events.get(requestId)
    if (list) list.push(head)
    else events.set(requestId, [head])
  }
  return events
}

/**
 * Every request of this profile, newest first, without sealed content:
 * what a list needs to say where each one stands.
 */
export function listRequestSummaries(scope: ProfileVault): RequestSummary[] {
  const events = byRequest(listEventHeads(scope))
  const rows = getDb().all<SummaryRow>(
    `${SUMMARY_QUERY} WHERE r.profile_id = ? ORDER BY r.created_at DESC, r.rowid DESC`,
    scope.profileId
  )
  return rows.map((row) => toSummary(row, events.get(row.id) ?? []))
}

/** A request without its sealed content, with whose it is: a row of the dashboard's "Everyone". */
export interface EveryoneSummary extends RequestSummary {
  profileId: string
}

/**
 * Every request of **every person** in the vault, newest first, without
 * sealed content.
 *
 * This is the one reader of requests that crosses from one person to
 * another, and it does so on purpose: the dashboard's "Everyone" shows a
 * household where all its requests stand. It gives only what a list shows
 * (broker, kind, state, dates, reference code) and whose each one is;
 * nothing sealed is opened, and no request can be changed through it.
 * Do not use it for a page about one person.
 */
export function listEveryoneSummaries(): EveryoneSummary[] {
  const events = byRequest(listEveryoneEventHeads())
  const rows = getDb().all<SummaryRow>(`${SUMMARY_QUERY} ORDER BY r.created_at DESC, r.rowid DESC`)
  return rows.map((row) => ({ ...toSummary(row, events.get(row.id) ?? []), profileId: row.profile_id }))
}

/**
 * One of this profile's requests without its sealed content, or `null`:
 * what can still be said of a request whose sealed part cannot be opened.
 * Opens nothing.
 */
export function getRequestSummary(scope: ProfileVault, id: string): RequestSummary | null {
  const row = getDb().get<SummaryRow>(`${SUMMARY_QUERY} WHERE r.id = ? AND r.profile_id = ?`, id, scope.profileId)
  if (!row) return null
  const events = listEventHeads(scope)
    .filter((head) => head.requestId === id)
    .map(({ type, occurredAt }) => ({ type, occurredAt }))
  return toSummary(row, events)
}

/** What `changeRequest` may change. Anything left out stays as it is. */
export interface RequestChange {
  status?: RequestStatus
  sentAt?: string
  dueAt?: string
  complaintSentAt?: string
  complaintDueAt?: string
  /** The whole sealed part, replacing the one stored. */
  letter?: RequestLetter
  /** An event to add to the request's history in the same transaction. */
  event?: {
    type: string
    /** A date (`YYYY-MM-DD`) for things the person dates by day. */
    occurredAt: string
    /** Free text. Sealed. */
    note?: string
    /** What else the event says (for example the two dates of a corrected sent date). Sealed. */
    detail?: Record<string, string>
  }
}

/** A request as a caller read it: what an optimistic write compares the row with. */
export type RequestAsRead = Pick<RequestRecord, 'id' | 'status' | 'updatedAt'>

/**
 * Applies one change to a request (a reply, a corrected date, a complaint,
 * a move to the regulator, a draft's new wording or address, a draft
 * recorded as sent) together with its event, if it has one, in one
 * transaction. **Every change to a stored request goes through here** (the
 * one other writer, a draft prepared from an earlier request, changes only
 * that request's timestamp, by the same `UPDATE`: `updateIfUnchanged`).
 *
 * `current` is the request as the caller read it and judged it. Nothing is
 * written when the row has changed since: its state and its timestamp must
 * still be the ones in `current`. So of two writers that read the same
 * row, the second is refused, whatever each of them changes.
 *
 * The row must also be this profile's: the profile ID is in the `UPDATE`,
 * so a request of another person is never written, even by a caller that
 * holds a true copy of its state and timestamp.
 *
 * This applies what it is given. The rules for which change is allowed
 * are the caller's (`src/lib/requests/lifecycle.ts`).
 *
 * @returns the row's new timestamp (its new version, see
 *   `src/lib/requests/version.ts`), or `null` when the request is gone, is
 *   not this profile's, or has changed since it was read
 */
export async function writeRequest(
  vault: ProfileVault,
  current: RequestAsRead,
  change: RequestChange
): Promise<string | null> {
  // Seal first: sealing is asynchronous, the transaction is not.
  const sets: string[] = []
  const values: (string | null)[] = []
  const set = (column: string, value: string | undefined) => {
    if (value === undefined) return
    sets.push(`${column} = ?`)
    values.push(value)
  }
  set('status', change.status)
  set('sent_at', change.sentAt)
  set('due_at', change.dueAt)
  set('complaint_sent_at', change.complaintSentAt)
  set('complaint_due_at', change.complaintDueAt)
  if (change.letter) set('sealed', await vault.seal('requests', current.id, change.letter))

  const eventId = randomUUID()
  let eventSealed: string | null = null
  if (change.event && (change.event.note !== undefined || change.event.detail !== undefined)) {
    eventSealed = await vault.seal('request_events', eventId, {
      ...(change.event.note !== undefined ? { note: change.event.note } : {}),
      ...(change.event.detail !== undefined ? { detail: change.event.detail } : {}),
    })
  }

  // The timestamp is what tells a later caller that the row has changed,
  // so two changes within one millisecond must not share one.
  const now = laterThan(current.updatedAt)
  set('updated_at', now)

  const db = getDb()
  return db.transaction(() => {
    if (!updateIfUnchanged(vault, current, sets, values)) return null
    if (change.event) {
      insertRequestEvent({
        id: eventId,
        requestId: current.id,
        type: change.event.type,
        occurredAt: change.event.occurredAt,
        sealed: eventSealed,
      })
    }
    return now
  })
}

/**
 * `writeRequest`, for a caller that only needs to know whether it happened.
 *
 * @returns false when the request is gone or has changed since it was read
 */
export async function changeRequest(
  vault: ProfileVault,
  current: RequestAsRead,
  change: RequestChange
): Promise<boolean> {
  return (await writeRequest(vault, current, change)) !== null
}

/**
 * Replaces the subject and body of a draft letter, as an optimistic write:
 * `current` is the draft as the caller read it.
 *
 * @returns the draft's new timestamp, or `null` when it is no longer a
 *   draft, is a web-form request (which has no letter), or has changed
 *   since it was read
 */
export async function saveDraftLetter(
  vault: ProfileVault,
  current: RequestAsRead & Pick<RequestRecord, 'channel' | 'letter'>,
  wording: { subject: string; body: string }
): Promise<string | null> {
  if (current.status !== 'draft' || current.channel === 'web_form') return null
  return writeRequest(vault, current, { letter: { ...current.letter, ...wording } })
}

/**
 * Moves a draft to `sent`, with its sent and due dates, the final wording
 * (when given), what it disclosed (when given; otherwise the list already
 * sealed with the draft stays) and a `sent` event, in one transaction and
 * as an optimistic write: `current` is the draft as the caller read it.
 *
 * @returns false when it is no longer a draft, or has changed since it was read
 */
export async function markRequestSent(
  vault: ProfileVault,
  current: RequestAsRead & Pick<RequestRecord, 'letter'>,
  input: { sentAt: string; dueAt: string; subject?: string; body?: string; disclosed?: DisclosedDetail[] }
): Promise<boolean> {
  if (current.status !== 'draft') return false
  return changeRequest(vault, current, {
    status: 'sent',
    sentAt: input.sentAt,
    dueAt: input.dueAt,
    letter: {
      ...current.letter,
      subject: input.subject ?? current.letter.subject,
      body: input.body ?? current.letter.body,
      ...(input.disclosed ? { disclosed: input.disclosed } : {}),
    },
    event: { type: 'sent', occurredAt: input.sentAt },
  })
}
