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
  channelTakes,
  isVerified,
  offeredChannels,
  type BrokerEntry,
  type Channel,
  type RulePack,
  type VerifiedBrokerEntry,
} from './schema'
import { syncRegistry } from './sync'

export { channelTakes, isVerified, offeredChannels } from './schema'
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

/**
 * The channels a letter to this broker can go by: email first, then post.
 * None for an unverified entry.
 *
 * @param kind with a kind of request: only the channels that take it
 *   (`kinds` in the entry). Without: every letter channel, for a letter
 *   that is not a request of a kind (a complaint).
 */
export function letterChannels(broker: BrokerEntry, kind?: string): LetterChannel[] {
  const offered = offeredChannels(broker).filter((channel) => kind === undefined || channelTakes(channel, kind))
  return [
    ...offered.filter((channel) => channel.type === 'email'),
    ...offered.filter((channel) => channel.type === 'post'),
  ]
}

/** Every web form of the entry. An entry may have one for each kind of request. None for an unverified entry. */
export function webFormChannels(broker: BrokerEntry): WebFormChannel[] {
  return offeredChannels(broker).filter((channel) => channel.type === 'web_form')
}

/**
 * The broker's own web form **for one kind of request**: the web form
 * whose `kinds` lists the kind, or the one that lists none. `null` when no
 * form takes that kind (or the entry is not verified).
 *
 * An entry may carry several web forms; the registry check makes sure no
 * two of them could take the same kind, so this is never a choice between
 * forms. There is deliberately no "the entry's web form" without a kind.
 */
export function webFormChannel(broker: BrokerEntry, kind: string): WebFormChannel | null {
  return webFormChannels(broker).find((channel) => channelTakes(channel, kind)) ?? null
}
