import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, dbFileExists, getDb } from '@/lib/db'
import { createTestVault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import { getBroker, getRulePack, listBrokers } from '../index'
import { loadRegistry } from '../load'
import { syncRegistry } from '../sync'

let test: TestVault

beforeEach(async () => {
  test = await createTestVault()
})

afterEach(() => {
  test.cleanup()
})

interface Row {
  slug: string
  source: string
  data: string
  content_hash: string
  verify_status: string
  removed_at: string | null
  updated_at: string
}

function rows(): Row[] {
  return getDb().all<Row>('SELECT * FROM brokers ORDER BY slug')
}

describe('syncRegistry', () => {
  it('inserts each registry broker once', () => {
    const registry = loadRegistry()
    expect(syncRegistry(registry)).toEqual({ inserted: 2, updated: 0, unchanged: 0, removed: 0 })
    expect(rows().map((row) => [row.slug, row.source, row.verify_status])).toEqual([
      ['equifax-marketing-au', 'registry', 'verified'],
      ['experian-au', 'registry', 'verified'],
    ])
    expect(syncRegistry(registry)).toEqual({ inserted: 0, updated: 0, unchanged: 2, removed: 0 })
  })

  it('updates a row whose content changed, by slug', () => {
    const registry = loadRegistry()
    syncRegistry(registry)

    const changed = structuredClone(registry)
    changed.brokers[0].notes = 'Changed.'
    changed.hashes[changed.brokers[0].slug] = 'f'.repeat(64)
    expect(syncRegistry(changed)).toEqual({ inserted: 0, updated: 1, unchanged: 1, removed: 0 })

    const row = rows().find((item) => item.slug === changed.brokers[0].slug)
    expect(row?.content_hash).toBe('f'.repeat(64))
    expect(JSON.parse(row?.data ?? '{}').notes).toBe('Changed.')
  })

  it('marks a broker that left the registry as removed instead of deleting it', () => {
    const registry = loadRegistry()
    syncRegistry(registry)

    const smaller = structuredClone(registry)
    const [gone] = smaller.brokers.splice(0, 1)
    delete smaller.hashes[gone.slug]
    expect(syncRegistry(smaller)).toEqual({ inserted: 0, updated: 0, unchanged: 1, removed: 1 })
    expect(rows()).toHaveLength(2)
    expect(rows().find((row) => row.slug === gone.slug)?.removed_at).not.toBeNull()

    // It comes back when the registry lists it again.
    syncRegistry(registry)
    expect(rows().find((row) => row.slug === gone.slug)?.removed_at).toBeNull()
  })

  it('leaves a custom broker with the same slug alone', () => {
    const registry = loadRegistry()
    const now = new Date().toISOString()
    getDb().run(
      `INSERT INTO brokers (slug, source, data, content_hash, verify_status, created_at, updated_at)
       VALUES ('experian-au', 'custom', '{}', 'x', 'unverified', ?, ?)`,
      now,
      now
    )
    syncRegistry(registry)
    expect(rows().find((row) => row.slug === 'experian-au')).toMatchObject({ source: 'custom', data: '{}' })
  })
})

describe('reading brokers', () => {
  it('syncs on first read and lists the registry brokers by name', () => {
    expect(rows()).toHaveLength(0)
    expect(listBrokers().map((entry) => entry.name)).toEqual([
      'Equifax Australia Marketing Services',
      'Experian Australia',
    ])
    expect(rows()).toHaveLength(2)
  })

  it('finds one broker by slug', () => {
    expect(getBroker('equifax-marketing-au')?.legal_name).toBe(
      'Equifax Australia Marketing Services Pty Limited'
    )
    expect(getBroker('nobody')).toBeNull()
  })

  it('does not list a removed broker', () => {
    listBrokers()
    getDb().run("UPDATE brokers SET removed_at = '2026-12-01T00:00:00.000Z' WHERE slug = 'experian-au'")
    expect(listBrokers().map((entry) => entry.slug)).toEqual(['equifax-marketing-au'])
  })

  it('syncs again after the database has been closed and reopened', () => {
    listBrokers()
    getDb().run('DELETE FROM brokers')
    closeDb()
    expect(listBrokers()).toHaveLength(2)
  })
})

describe('rule packs', () => {
  it('finds the Australian pack without touching the database', () => {
    closeDb()
    process.env.REMOVE_ME_DATA_DIR = join(test.dir, 'not-created')
    expect(getRulePack('AU')?.response_days).toBe(30)
    expect(getRulePack('NZ')).toBeNull()
    expect(dbFileExists()).toBe(false)
  })
})
