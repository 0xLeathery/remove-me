/**
 * The registry as the app uses it.
 *
 * - The files are read and validated once per process.
 * - Brokers are served from those files, held in memory. Where a letter is
 *   addressed never depends on the database: the `brokers` table is a
 *   plaintext copy that anyone who can write the file could change.
 * - The table exists so that a request can point at its broker, and so an
 *   old request can still name a broker that has left the registry. It is
 *   brought up to date the first time brokers are read after the database
 *   is opened, not at server start: the database file must not exist before
 *   the vault is set up. Every caller sits behind `requireUnlocked()`, so by
 *   then it does.
 * - Rule packs are used straight from the files and never touch the database.
 */
import 'server-only'
import { getDb } from '@/lib/db'
import { getBrokerRow } from '@/lib/db/repositories/brokers'
import { loadRegistry, type Registry } from './load'
import {
  isVerified,
  offeredChannels,
  type BrokerEntry,
  type Channel,
  type RulePack,
  type VerifiedBrokerEntry,
} from './schema'
import { syncRegistry } from './sync'

export { isVerified, offeredChannels } from './schema'
export type {
  BrokerEntry,
  Channel,
  FormField,
  FormFieldValue,
  IdentifierNeed,
  RequestKind,
  RulePack,
  VerifiedBrokerEntry,
} from './schema'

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

function byName(a: BrokerEntry, b: BrokerEntry): number {
  return a.name.localeCompare(b.name, 'en')
}

/** Every broker in the registry files, by name. Call only behind `requireUnlocked()`. */
export function listBrokers(): BrokerEntry[] {
  ensureSynced()
  return [...getRegistry().brokers].sort(byName)
}

/**
 * The brokers a person under `regime` (for example `AU`) can write to:
 * checked against the company's own site, and covering that regime.
 */
export function listVerifiedBrokers(regime: string): VerifiedBrokerEntry[] {
  return listBrokers()
    .filter(isVerified)
    .filter((entry) => entry.jurisdictions.includes(regime))
}

/** Entries nobody has checked. For a read-only list; nothing is ever prepared for them. */
export function listUnverifiedBrokers(): BrokerEntry[] {
  return listBrokers().filter((entry) => !isVerified(entry))
}

/** One broker by slug from the registry files, or `null`. Call only behind `requireUnlocked()`. */
export function getBroker(slug: string): BrokerEntry | null {
  ensureSynced()
  return getRegistry().brokers.find((entry) => entry.slug === slug) ?? null
}

/**
 * A broker's name for display: from the registry files, or, for a broker
 * that has since left the registry, the name the database copy kept. A
 * name only: contact details never come from the database.
 */
export function brokerName(slug: string): string | null {
  const current = getBroker(slug)
  if (current) return current.name
  try {
    const stored: unknown = JSON.parse(getBrokerRow(slug)?.data ?? 'null')
    const name = (stored as { name?: unknown } | null)?.name
    return typeof name === 'string' && name.trim().length > 0 ? name : null
  } catch {
    return null
  }
}

/** The rule pack for a regime such as `AU`, or `null`. */
export function getRulePack(regime: string): RulePack | null {
  return getRegistry().rules.find((pack) => pack.regime === regime) ?? null
}

/** The legal regime of a jurisdiction: `AU-QLD` → `AU`. */
export function regimeOf(jurisdiction: string): string {
  return jurisdiction.split('-')[0]
}

/** A channel a written letter can go to. */
export type LetterChannel = Extract<Channel, { type: 'post' | 'email' }>
export type WebFormChannel = Extract<Channel, { type: 'web_form' }>

/** The channels a letter to this broker can go by: email first, then post. None for an unverified entry. */
export function letterChannels(broker: BrokerEntry): LetterChannel[] {
  const offered = offeredChannels(broker)
  return [
    ...offered.filter((channel) => channel.type === 'email'),
    ...offered.filter((channel) => channel.type === 'post'),
  ]
}

/** The broker's own web form, when it has one and the entry is verified. */
export function webFormChannel(broker: BrokerEntry): WebFormChannel | null {
  return offeredChannels(broker).find((channel) => channel.type === 'web_form') ?? null
}

/**
 * The channel a letter to this broker would use when none is chosen, or
 * `null` when the broker takes no letters (for example only its web form).
 */
export function letterChannel(broker: BrokerEntry): LetterChannel | null {
  return letterChannels(broker)[0] ?? null
}
