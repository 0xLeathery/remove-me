import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, dbFileExists, getDb } from '@/lib/db'
import { createTestVault, type TestVault } from '@/lib/db/repositories/__tests__/helpers'
import {
  brokerName,
  getBroker,
  getRulePack,
  letterChannels,
  listBrokers,
  listUnverifiedBrokers,
  listVerifiedBrokers,
  regimeOf,
  webFormChannel,
} from '../index'
import { loadRegistry } from '../load'
import { syncRegistry } from '../sync'

let test: TestVault

/** Everything in the registry shipped with the app, and how much of it is verified. */
const TOTAL = loadRegistry().brokers.length
const VERIFIED = loadRegistry().brokers.filter((entry) => entry.verification.status === 'verified')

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
    expect(syncRegistry(registry)).toEqual({ inserted: TOTAL, updated: 0, unchanged: 0, removed: 0 })
    const stored = rows().map((row) => [row.slug, row.source, row.verify_status])
    expect(stored).toContainEqual(['equifax-marketing-au', 'registry', 'verified'])
    expect(stored).toContainEqual(['experian-au', 'registry', 'verified'])
    expect(stored).toContainEqual(['us-spokeo', 'registry', 'unverified'])
    expect(rows().filter((row) => row.verify_status === 'verified')).toHaveLength(VERIFIED.length)
    expect(rows().filter((row) => row.verify_status === 'unverified')).toHaveLength(TOTAL - VERIFIED.length)
    expect(syncRegistry(registry)).toEqual({ inserted: 0, updated: 0, unchanged: TOTAL, removed: 0 })
  })

  it('copies no contact detail of an unverified entry into the database, because the entry has none', () => {
    syncRegistry(loadRegistry())
    const unchecked = rows().filter((row) => row.verify_status === 'unverified')
    expect(unchecked).toHaveLength(TOTAL - VERIFIED.length)
    for (const row of unchecked) {
      expect(row.data, row.slug).not.toMatch(/@|:\/\/|\d(?:[\s().-]*\d){6,}/)
      expect(JSON.parse(row.data), row.slug).toMatchObject({ channels: [], honours: [], limits: [] })
    }
  })

  it('updates a row whose content changed, by slug', () => {
    const registry = loadRegistry()
    syncRegistry(registry)

    const changed = structuredClone(registry)
    changed.brokers[0].notes = 'Changed.'
    changed.hashes[changed.brokers[0].slug] = 'f'.repeat(64)
    expect(syncRegistry(changed)).toEqual({ inserted: 0, updated: 1, unchanged: TOTAL - 1, removed: 0 })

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
    expect(syncRegistry(smaller)).toEqual({ inserted: 0, updated: 0, unchanged: TOTAL - 1, removed: 1 })
    expect(rows()).toHaveLength(TOTAL)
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
  it('syncs on first read and lists every registry broker by name', () => {
    expect(rows()).toHaveLength(0)
    const names = listBrokers().map((entry) => entry.name)
    expect(names).toHaveLength(TOTAL)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
    expect(rows()).toHaveLength(TOTAL)
  })

  it('lists for a regime only the verified brokers that cover it', () => {
    const listed = listVerifiedBrokers('AU').map((entry) => entry.name)
    expect(listed).toEqual(VERIFIED.map((entry) => entry.name).sort((a, b) => a.localeCompare(b)))
    expect(listed).toContain('Equifax Australia Marketing Services')
    expect(listed).toContain('Experian Australia')
    expect(listVerifiedBrokers('US')).toEqual([])
    expect(listVerifiedBrokers('NZ')).toEqual([])
  })

  it('lists the unverified entries apart, and offers no channel of theirs', () => {
    const unverified = listUnverifiedBrokers()
    expect(unverified).toHaveLength(TOTAL - VERIFIED.length)
    for (const entry of unverified) {
      expect(entry.verification.status).toBe('unverified')
      expect(letterChannels(entry)).toEqual([])
      expect(webFormChannel(entry, 'stop_marketing')).toBeNull()
    }
  })

  it('finds one broker by slug', () => {
    expect(getBroker('equifax-marketing-au')?.legal_name).toBe(
      'Equifax Australia Marketing Services Pty Limited'
    )
    expect(getBroker('nobody')).toBeNull()
  })

  it('offers a letter by email first, then by post, and knows a web form', () => {
    const equifax = getBroker('equifax-marketing-au')!
    expect(letterChannels(equifax).map((channel) => channel.type)).toEqual(['email', 'post'])
    expect(webFormChannel(equifax, 'stop_marketing')).toBeNull()

    const experian = getBroker('experian-au')!
    expect(letterChannels(experian)).toEqual([])
    expect(webFormChannel(experian, 'stop_marketing')?.url).toBe(
      'https://www.experian.com.au/data-and-marketing/consumer-opt-out'
    )
    // A form is the form for a kind: Experian honours stop-marketing only, and its form takes that.
    expect(experian.honours).toEqual(['stop_marketing'])
  })

  // The table is plaintext: whoever can write the file can change it. Where
  // a letter goes must come from the registry files.
  it('never takes a contact detail from the database copy', () => {
    listBrokers()
    const forged = JSON.parse(rows().find((row) => row.slug === 'equifax-marketing-au')!.data)
    forged.channels = [{ type: 'email', address: 'someone-else@example.test' }]
    forged.legal_name = 'Someone Else Pty Ltd'
    getDb().run("UPDATE brokers SET data = ? WHERE slug = 'equifax-marketing-au'", JSON.stringify(forged))

    const equifax = getBroker('equifax-marketing-au')!
    expect(equifax.legal_name).toBe('Equifax Australia Marketing Services Pty Limited')
    expect(letterChannels(equifax)[0]).toEqual({ type: 'email', address: 'customercomplaintsAU@equifax.com' })
    expect(JSON.stringify(listBrokers())).not.toContain('someone-else@example.test')
  })

  it('still lists a broker whose database row was marked removed by hand', () => {
    listBrokers()
    getDb().run("UPDATE brokers SET removed_at = '2026-12-01T00:00:00.000Z' WHERE slug = 'experian-au'")
    expect(listBrokers().map((entry) => entry.slug)).toContain('experian-au')
  })

  it('names a broker that has left the registry from the database copy, and gives nothing else of it', () => {
    listBrokers()
    const now = new Date().toISOString()
    getDb().run(
      `INSERT INTO brokers (slug, source, data, content_hash, verify_status, removed_at, created_at, updated_at)
       VALUES ('gone-broker', 'registry', ?, 'x', 'verified', ?, ?, ?)`,
      JSON.stringify({ name: 'Gone Broker', channels: [{ type: 'email', address: 'gone@example.test' }] }),
      now,
      now,
      now
    )
    expect(brokerName('gone-broker')).toBe('Gone Broker')
    expect(getBroker('gone-broker')).toBeNull()
    expect(brokerName('equifax-marketing-au')).toBe('Equifax Australia Marketing Services')
    expect(brokerName('nobody')).toBeNull()
  })

  it('syncs again after the database has been closed and reopened', () => {
    listBrokers()
    getDb().run('DELETE FROM brokers')
    closeDb()
    expect(listBrokers()).toHaveLength(TOTAL)
    expect(rows()).toHaveLength(TOTAL)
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

  it('reads the regime from a jurisdiction code', () => {
    expect(regimeOf('AU-QLD')).toBe('AU')
    expect(regimeOf('NZ')).toBe('NZ')
  })
})
