/**
 * Copies the registry into the `brokers` table: insert new entries, update
 * changed ones (by content hash), mark vanished ones as removed.
 */
import 'server-only'
import { getDb } from '@/lib/db'
import { markRegistryBrokersRemoved, upsertRegistryBroker } from '@/lib/db/repositories/brokers'
import type { Registry } from './load'

export interface SyncResult {
  inserted: number
  updated: number
  unchanged: number
  removed: number
}

export function syncRegistry(registry: Registry): SyncResult {
  const now = new Date().toISOString()
  const result: SyncResult = { inserted: 0, updated: 0, unchanged: 0, removed: 0 }

  getDb().transaction(() => {
    for (const entry of registry.brokers) {
      const outcome = upsertRegistryBroker(
        {
          slug: entry.slug,
          data: JSON.stringify(entry),
          contentHash: registry.hashes[entry.slug],
          verifyStatus: entry.verification.status,
        },
        now
      )
      if (outcome !== 'skipped') result[outcome] += 1
    }
    result.removed = markRegistryBrokersRemoved(
      registry.brokers.map((entry) => entry.slug),
      now
    )
  })

  return result
}
