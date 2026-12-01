/**
 * Brokers. Rows come from the registry files (source `registry`) or, later,
 * from the user (source `custom`). `data` is the broker entry as JSON: it
 * is public information, so nothing here is sealed. Rows are never deleted;
 * a broker that leaves the registry gets `removed_at`.
 *
 * The table is what requests point at (`requests.broker_slug`) and what
 * names a broker in lists. It is plaintext, so nothing reads a contact
 * detail from it: those come from the registry files (`src/lib/registry`).
 */
import 'server-only'
import { getDb } from '@/lib/db'

export interface BrokerRow {
  slug: string
  source: 'registry' | 'custom'
  data: string
  content_hash: string
  verify_status: string
  removed_at: string | null
}

export interface RegistryBrokerInput {
  slug: string
  /** The entry as JSON. */
  data: string
  contentHash: string
  verifyStatus: string
}

export type UpsertOutcome = 'inserted' | 'updated' | 'unchanged' | 'skipped'

const COLUMNS = 'slug, source, data, content_hash, verify_status, removed_at'

/**
 * Inserts a registry broker, or updates it when its content hash changed.
 * A row the user made (`custom`) with the same slug is left alone.
 */
export function upsertRegistryBroker(input: RegistryBrokerInput, now: string): UpsertOutcome {
  const db = getDb()
  const existing = db.get<BrokerRow>(`SELECT ${COLUMNS} FROM brokers WHERE slug = ?`, input.slug)

  if (!existing) {
    db.run(
      `INSERT INTO brokers (slug, source, data, content_hash, verify_status, created_at, updated_at)
       VALUES (?, 'registry', ?, ?, ?, ?, ?)`,
      input.slug,
      input.data,
      input.contentHash,
      input.verifyStatus,
      now,
      now
    )
    return 'inserted'
  }

  if (existing.source !== 'registry') return 'skipped'

  if (existing.content_hash === input.contentHash && existing.removed_at === null) return 'unchanged'

  db.run(
    `UPDATE brokers
        SET data = ?, content_hash = ?, verify_status = ?, removed_at = NULL, updated_at = ?
      WHERE slug = ?`,
    input.data,
    input.contentHash,
    input.verifyStatus,
    now,
    input.slug
  )
  return existing.content_hash === input.contentHash ? 'unchanged' : 'updated'
}

/**
 * Marks registry brokers that are not in `keepSlugs` as removed.
 * @returns how many were newly marked
 */
export function markRegistryBrokersRemoved(keepSlugs: readonly string[], now: string): number {
  const db = getDb()
  const current = db.all<{ slug: string }>(
    "SELECT slug FROM brokers WHERE source = 'registry' AND removed_at IS NULL"
  )
  let removed = 0
  for (const { slug } of current) {
    if (keepSlugs.includes(slug)) continue
    db.run('UPDATE brokers SET removed_at = ?, updated_at = ? WHERE slug = ?', now, now, slug)
    removed += 1
  }
  return removed
}

/** One broker by slug (also when removed, so old requests can still name it). */
export function getBrokerRow(slug: string): BrokerRow | undefined {
  return getDb().get<BrokerRow>(`SELECT ${COLUMNS} FROM brokers WHERE slug = ?`, slug)
}
