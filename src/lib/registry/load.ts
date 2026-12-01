/**
 * Reads and validates the registry directory.
 *
 * The files ship with the app (`registry/` beside the server; see
 * `outputFileTracingIncludes` in `next.config.ts`). Nothing here touches
 * the network or the database.
 */
import 'server-only'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { brokerSchema, rulePackSchema, type BrokerEntry, type RulePack } from './schema'

export interface Registry {
  /** Sorted by slug. */
  brokers: BrokerEntry[]
  rules: RulePack[]
  /** SHA-256 of each broker's validated content, by slug. */
  hashes: Record<string, string>
}

/** A registry file or folder that cannot be used. The message names it. */
export class RegistryError extends Error {
  constructor(file: string, problem: string) {
    super(`Registry ${file}: ${problem}`)
    this.name = 'RegistryError'
  }
}

/** Where the registry lives: `registry/` in the directory the server runs from. */
export function registryDir(): string {
  return join(process.cwd(), 'registry')
}

function yamlFiles(dir: string): string[] {
  // A missing folder means the registry did not travel with the app. Reading
  // it as empty would mark every broker as removed.
  if (!existsSync(dir)) throw new RegistryError(dir, 'the folder is missing')
  return readdirSync(dir)
    .filter((name) => name.endsWith('.yaml'))
    .sort()
}

function readEntry<T>(dir: string, name: string, schema: z.ZodType<T>): T {
  const label = join(dir, name)
  let raw: unknown
  try {
    raw = parse(readFileSync(label, 'utf8'))
  } catch (error) {
    throw new RegistryError(label, error instanceof Error ? error.message : 'cannot be read')
  }
  const result = schema.safeParse(raw)
  if (!result.success) throw new RegistryError(label, z.prettifyError(result.error))
  return result.data
}

/**
 * Loads every broker and rule pack. Throws `RegistryError` on the first
 * file that fails, so a bad entry is never half-used.
 */
export function loadRegistry(dir: string = registryDir()): Registry {
  const brokers: BrokerEntry[] = []
  const hashes: Record<string, string> = {}
  for (const name of yamlFiles(join(dir, 'brokers'))) {
    const entry = readEntry(join(dir, 'brokers'), name, brokerSchema)
    if (name !== `${entry.slug}.yaml`) {
      throw new RegistryError(join(dir, 'brokers', name), `the file name must be ${entry.slug}.yaml`)
    }
    brokers.push(entry)
    hashes[entry.slug] = createHash('sha256').update(JSON.stringify(entry), 'utf8').digest('hex')
  }

  const rules: RulePack[] = []
  for (const name of yamlFiles(join(dir, 'rules'))) {
    const pack = readEntry(join(dir, 'rules'), name, rulePackSchema)
    if (name !== `${pack.regime.toLowerCase()}.yaml`) {
      throw new RegistryError(
        join(dir, 'rules', name),
        `the file name must be ${pack.regime.toLowerCase()}.yaml`
      )
    }
    rules.push(pack)
  }

  return { brokers, rules, hashes }
}
