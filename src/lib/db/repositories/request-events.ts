/**
 * The history of a request. Append-only: rows are inserted and never
 * changed (the schema enforces it). The optional note is sealed.
 */
import 'server-only'
import { randomUUID } from 'node:crypto'
import { getDb } from '@/lib/db'
import type { UnlockedVault } from '@/lib/vault'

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
 * inside another repository's transaction; everything else should call
 * `appendRequestEvent`.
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

/** Adds an event to a request's history. */
export async function appendRequestEvent(
  vault: UnlockedVault,
  event: NewRequestEvent
): Promise<string> {
  const id = randomUUID()
  const sealed =
    event.note === undefined ? null : await vault.seal('request_events', id, { note: event.note })
  insertRequestEvent({
    id,
    requestId: event.requestId,
    type: event.type,
    occurredAt: event.occurredAt,
    sealed,
  })
  return id
}

/** A request's history, in the order it was recorded. */
export async function listRequestEvents(
  vault: UnlockedVault,
  requestId: string
): Promise<RequestEvent[]> {
  const rows = getDb().all<EventRow>(
    `SELECT id, request_id, type, occurred_at, sealed
       FROM request_events WHERE request_id = ? ORDER BY created_at, rowid`,
    requestId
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
 * The kind and date of every event of every request, in the order
 * recorded. Nothing sealed is opened: lists use this to tell where each
 * request stands.
 */
export function listEventHeads(): (EventHead & { requestId: string })[] {
  return getDb()
    .all<{ request_id: string; type: string; occurred_at: string }>(
      'SELECT request_id, type, occurred_at FROM request_events ORDER BY created_at, rowid'
    )
    .map((row) => ({ requestId: row.request_id, type: row.type, occurredAt: row.occurred_at }))
}
