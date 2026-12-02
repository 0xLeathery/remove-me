/**
 * The history of a request. Append-only: rows are inserted and never
 * changed (the schema enforces it). The optional note is sealed.
 *
 * An event belongs to a request, and a request to one person. Every
 * function here that takes a `ProfileVault` reads or adds only events of
 * that profile's requests: the profile ID is in the query, through the
 * `requests` row.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import type { ProfileVault } from '@/lib/profile/scope'

interface EventRow {
  id: string
  request_id: string
  type: string
  occurred_at: string
  sealed: string | null
}

export interface RequestEvent {
  id: string
  requestId: string
  /** For example `created`, `sent`, `note`. */
  type: string
  /** When it happened: a timestamp, or a date for things the user dates by day. */
  occurredAt: string
  note?: string
  /** What else the event says, for example the two dates of a corrected sent date. */
  detail?: Record<string, string>
}

/** The plaintext part of an event: what happened and when. */
export interface EventHead {
  type: string
  occurredAt: string
}

export interface NewRequestEvent {
  requestId: string
  type: string
  occurredAt: string
  /** Free text. May hold personal details, so it is sealed. */
  note?: string
}

/**
 * Inserts an event whose content is already sealed (or has none). For use
 * inside another repository's transaction, **after that transaction has
 * made sure the request is the caller's profile's**; everything else
 * should call `appendRequestEvent`.
 */
export function insertRequestEvent(event: {
  id: string
  requestId: string
  type: string
  occurredAt: string
  sealed: string | null
}): void {
  getDb().run(
    `INSERT INTO request_events (id, request_id, type, occurred_at, sealed, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    event.id,
    event.requestId,
    event.type,
    event.occurredAt,
    event.sealed,
    new Date().toISOString()
  )
}

/** Whether the request is one of this profile's. */
function ownsRequest(scope: ProfileVault, requestId: string): boolean {
  return (
    getDb().get('SELECT 1 AS found FROM requests WHERE id = ? AND profile_id = ?', requestId, scope.profileId) !==
    undefined
  )
}

/**
 * Adds an event to the history of one of this profile's requests.
 *
 * @returns the new event's ID, or `null` when this profile has no such request (nothing is written)
 */
export async function appendRequestEvent(
  vault: ProfileVault,
  event: NewRequestEvent
): Promise<string | null> {
  if (!ownsRequest(vault, event.requestId)) return null
  const id = randomUUID()
  const sealed =
    event.note === undefined ? null : await vault.seal('request_events', id, { note: event.note })
  return getDb().transaction(() => {
    // Sealing yielded to other requests: look again before writing.
    if (!ownsRequest(vault, event.requestId)) return null
    insertRequestEvent({
      id,
      requestId: event.requestId,
      type: event.type,
      occurredAt: event.occurredAt,
      sealed,
    })
    return id
  })
}

/** The history of one of this profile's requests, in the order it was recorded. Empty for anyone else's. */
export async function listRequestEvents(
  vault: ProfileVault,
  requestId: string
): Promise<RequestEvent[]> {
  const rows = getDb().all<EventRow>(
    `SELECT e.id, e.request_id, e.type, e.occurred_at, e.sealed
       FROM request_events e JOIN requests r ON r.id = e.request_id
      WHERE e.request_id = ? AND r.profile_id = ?
      ORDER BY e.created_at, e.rowid`,
    requestId,
    vault.profileId
  )
  return Promise.all(
    rows.map(async (row) => {
      const event: RequestEvent = {
        id: row.id,
        requestId: row.request_id,
        type: row.type,
        occurredAt: row.occurred_at,
      }
      if (row.sealed !== null) {
        const secret = await vault.open<{ note?: string; detail?: Record<string, string> }>(
          'request_events',
          row.id,
          row.sealed
        )
        if (secret.note !== undefined) event.note = secret.note
        if (secret.detail !== undefined) event.detail = secret.detail
      }
      return event
    })
  )
}

/**
 * The kind and date of every event of every request of **everyone** in the
 * vault, in the order recorded. Only for `listEveryoneSummaries`, the
 * dashboard's "Everyone": nothing else reads across people.
 */
export function listEveryoneEventHeads(): (EventHead & { requestId: string })[] {
  return getDb()
    .all<{ request_id: string; type: string; occurred_at: string }>(
      'SELECT request_id, type, occurred_at FROM request_events ORDER BY created_at, rowid'
    )
    .map((row) => ({ requestId: row.request_id, type: row.type, occurredAt: row.occurred_at }))
}

/**
 * The kind and date of every event of every request of this profile, in
 * the order recorded. Nothing sealed is opened: lists use this to tell
 * where each request stands.
 */
export function listEventHeads(scope: ProfileVault): (EventHead & { requestId: string })[] {
  return getDb()
    .all<{ request_id: string; type: string; occurred_at: string }>(
      `SELECT e.request_id, e.type, e.occurred_at
         FROM request_events e JOIN requests r ON r.id = e.request_id
        WHERE r.profile_id = ?
        ORDER BY e.created_at, e.rowid`,
      scope.profileId
    )
    .map((row) => ({ requestId: row.request_id, type: row.type, occurredAt: row.occurred_at }))
}
