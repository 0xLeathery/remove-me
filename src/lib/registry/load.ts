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
  /** The problem without the file name. */
  readonly problem: string

  constructor(file: string, problem: string) {
    super(`Registry ${file}: ${problem}`)
    this.name = 'RegistryError'
    this.problem = problem
  }
}

/** Where the registry lives: `registry/` in the directory the server runs from. */
export function registryDir(): string {
  return join(process.cwd(), 'registry')
}

/** Something wrong with one registry file or folder. */
export interface RegistryProblem {
  file: string
  problem: string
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
 * Reads every file. Each problem goes to `report`; a file with a problem is
 * left out of the result.
 *
 * Checked: the schema, that a file is named after its slug (or regime), and
 * that no slug belongs to two brokers, and that no domain belongs to two
 * brokers in the same jurisdiction. One company may have an entry per country
 * on the same domain, because its contact details differ by country.
 */
function readRegistry(dir: string, report: (problem: RegistryProblem) => void): Registry {
  const attempt = (file: string, step: () => void): void => {
    try {
      step()
    } catch (error) {
      if (!(error instanceof RegistryError)) throw error
      report({ file, problem: error.problem })
    }
  }
  const fail = (file: string, problem: string): never => {
    throw new RegistryError(file, problem)
  }

  const brokers: BrokerEntry[] = []
  const hashes: Record<string, string> = {}
  /** Which file first used a slug, and which files use a domain and where. */
  const slugs = new Map<string, string>()
  const domains = new Map<string, { file: string; jurisdictions: string[] }[]>()
  const brokersDir = join(dir, 'brokers')

  let names: string[] = []
  attempt(brokersDir, () => {
    names = yamlFiles(brokersDir)
  })
  for (const name of names) {
    const file = join(brokersDir, name)
    attempt(file, () => {
      const entry = readEntry(brokersDir, name, brokerSchema)
      const usedBy = slugs.get(entry.slug)
      if (usedBy) fail(file, `the slug ${entry.slug} is already used by ${usedBy}`)
      if (name !== `${entry.slug}.yaml`) fail(file, `the file name must be ${entry.slug}.yaml`)
      for (const domain of entry.domains) {
        const claimedBy = (domains.get(domain.toLowerCase()) ?? []).find((other) =>
          other.jurisdictions.some((jurisdiction) => entry.jurisdictions.includes(jurisdiction))
        )
        if (claimedBy) fail(file, `the domain ${domain.toLowerCase()} already belongs to ${claimedBy.file}`)
      }
      slugs.set(entry.slug, name)
      for (const domain of entry.domains) {
        const key = domain.toLowerCase()
        domains.set(key, [...(domains.get(key) ?? []), { file: name, jurisdictions: entry.jurisdictions }])
      }
      brokers.push(entry)
      hashes[entry.slug] = createHash('sha256').update(JSON.stringify(entry), 'utf8').digest('hex')
    })
  }

  const rules: RulePack[] = []
  const rulesDir = join(dir, 'rules')
  names = []
  attempt(rulesDir, () => {
    names = yamlFiles(rulesDir)
  })
  for (const name of names) {
    const file = join(rulesDir, name)
    attempt(file, () => {
      const pack = readEntry(rulesDir, name, rulePackSchema)
      if (name !== `${pack.regime.toLowerCase()}.yaml`) {
        fail(file, `the file name must be ${pack.regime.toLowerCase()}.yaml`)
      }
      rules.push(pack)
    })
  }

  return { brokers, rules, hashes }
}

/**
 * Loads every broker and rule pack. Throws `RegistryError` on the first
 * file that fails, so a bad entry is never half-used.
 */
export function loadRegistry(dir: string = registryDir()): Registry {
  return readRegistry(dir, ({ file, problem }) => {
    throw new RegistryError(file, problem)
  })
}

/**
 * Validates the whole registry and lists every problem, for
 * `npm run registry:check`. An empty list means the app would load it.
 */
export function checkRegistry(dir: string = registryDir()): {
  problems: RegistryProblem[]
  /** How many broker files and rule packs are sound. */
  brokers: number
  rules: number
} {
  const problems: RegistryProblem[] = []
  const registry = readRegistry(dir, (problem) => problems.push(problem))
  return { problems, brokers: registry.brokers.length, rules: registry.rules.length }
}
