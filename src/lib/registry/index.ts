/**
 * The registry as the app uses it.
 *
 * - The files are read and validated once per process.
 * - Brokers are read from the `brokers` table. The table is brought up to
 *   date the first time brokers are read after the database is opened, not
 *   at server start: the database file must not exist before the vault is
 *   set up. Every caller sits behind `requireUnlocked()`, so by then it does.
 * - Rule packs are used straight from the files and never touch the database.
 */
import 'server-only'
import { getDb } from '@/lib/db'
import { getBrokerRow, listBrokerRows, type BrokerRow } from '@/lib/db/repositories/brokers'
import { loadRegistry, type Registry } from './load'
import { brokerSchema, type BrokerEntry, type Channel, type RulePack } from './schema'
import { syncRegistry } from './sync'

export type { BrokerEntry, Channel, RequestKind, RulePack } from './schema'

interface RegistryState {
  registry?: Registry
  /** Database handles that have been synced. A reopened database gets a new handle. */
  synced: WeakSet<object>
}

const SLOT = Symbol.for('remove-me.registry')
const store = globalThis as { [SLOT]?: RegistryState }

function state(): RegistryState {
  return (store[SLOT] ??= { synced: new WeakSet() })
}

/** The validated registry files, read on first use. */
export function getRegistry(): Registry {
  const current = state()
  return (current.registry ??= loadRegistry())
}

function ensureSynced(): void {
  const current = state()
  const db = getDb()
  if (current.synced.has(db)) return
  syncRegistry(getRegistry())
  current.synced.add(db)
}

function toEntry(row: BrokerRow): BrokerEntry | null {
  try {
    const parsed = brokerSchema.safeParse(JSON.parse(row.data))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** Every current broker, by name. Call only behind `requireUnlocked()`. */
export function listBrokers(): BrokerEntry[] {
  ensureSynced()
  return listBrokerRows()
    .map(toEntry)
    .filter((entry): entry is BrokerEntry => entry !== null)
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
}

/** One broker by slug, or `null`. Call only behind `requireUnlocked()`. */
export function getBroker(slug: string): BrokerEntry | null {
  ensureSynced()
  const row = getBrokerRow(slug)
  return row ? toEntry(row) : null
}

/** The rule pack for a regime such as `AU`, or `null`. */
export function getRulePack(regime: string): RulePack | null {
  return getRegistry().rules.find((pack) => pack.regime === regime) ?? null
}

/** A channel a written letter can go to. */
export type LetterChannel = Extract<Channel, { type: 'post' | 'email' }>

/**
 * The channel a letter to this broker would use, or `null` when the broker
 * only takes requests another way (for example through its own web form).
 */
export function letterChannel(broker: BrokerEntry): LetterChannel | null {
  const email = broker.channels.find((channel) => channel.type === 'email')
  if (email) return email
  return broker.channels.find((channel) => channel.type === 'post') ?? null
}
