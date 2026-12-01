/**
 * One-off: turned the project's original seed list of US data brokers
 * (`src/lib/brokers/seed-data.ts`, 59 entries, January 2026) into registry
 * files, `registry/brokers/us-<slug>.yaml`.
 *
 *   node scripts/convert-seeds.mjs [path/to/seed-data.ts]
 *
 * It was run once, its output committed, and the seed list then deleted, so
 * it only runs again with a copy of that file (the last commit holding it
 * is the parent of the one that removed `src/lib/brokers`).
 *
 * Nothing in the seed list was ever checked against a company's own site,
 * and nothing is checked here. Every entry is written as `unverified`:
 * the app lists such entries read-only and never prepares a request for
 * them. What is carried over:
 *
 *   name, domain, category        as they were
 *   opt_out_url                   a `web_form` channel (fields not recorded)
 *   opt_out_email                 an `email` channel (never offered while unverified)
 *   required_info                 `identifiers_needed`, for the details the registry knows
 *   estimated_days                `expected_days`
 *   everything else               a sentence appended to `notes`, so nothing is lost
 *
 * `honours` is left out: the seed list did not say which kinds of request
 * a company acts on.
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stringify } from 'yaml'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(process.argv[2] ?? join(root, 'src', 'lib', 'brokers', 'seed-data.ts'))
const outDir = join(root, 'registry', 'brokers')

const ORIGIN =
  "Imported from the project's original seed list (January 2026). Never checked against the company's site."

/** `required_info` values the registry has a name for. */
const NEEDS = { name: 'name', email: 'email', phone: 'phone', address: 'address', dob: 'date_of_birth' }
/** The rest, in words for the note. */
const OTHER_NEEDS = {
  ssn_last4: 'the last four digits of a social security number',
  photo_id: 'photo ID',
  profile_url: 'the link to your listing',
}

if (!existsSync(source)) {
  console.error(`No seed list at ${source}. It was deleted after the conversion; pass a copy as the argument.`)
  process.exit(1)
}

// The seed list is a TypeScript module. Node strips the types itself.
registerHooks({
  load(url, context, nextLoad) {
    return nextLoad(url, url.endsWith('.ts') ? { ...context, format: 'module-typescript' } : context)
  },
})
const { seedBrokers } = await import(pathToFileURL(source).href)

function slugOf(name) {
  return `us-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`
}

function sentence(text) {
  const trimmed = text.trim()
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`
}

function notesOf(seed) {
  const extras = []
  if (seed.opt_out_method !== 'web_form' && seed.opt_out_method !== 'email') {
    extras.push(`opt-out method "${seed.opt_out_method}"`)
  }
  if (seed.opt_out_phone) extras.push(`phone ${seed.opt_out_phone}`)
  const others = seed.required_info.filter((item) => item in OTHER_NEEDS).map((item) => OTHER_NEEDS[item])
  if (others.length > 0) extras.push(`also asks for ${others.join(' and ')}`)
  if (seed.verification_type) extras.push(`confirms by ${seed.verification_type}`)
  if (seed.difficulty) extras.push(`difficulty ${seed.difficulty}`)
  if (seed.california_registered) extras.push('registered as a data broker in California')

  const parts = []
  if (seed.notes) parts.push(sentence(seed.notes))
  if (extras.length > 0) parts.push(`Also in the seed list: ${extras.join('; ')}.`)
  return parts.join(' ')
}

function entryOf(seed) {
  const channels = []
  if (seed.opt_out_url) channels.push({ type: 'web_form', url: seed.opt_out_url })
  if (seed.opt_out_email) channels.push({ type: 'email', address: seed.opt_out_email })
  if (channels.length === 0) throw new Error(`${seed.name}: the seed entry has no link and no email address`)

  const unknown = seed.required_info.filter((item) => !(item in NEEDS) && !(item in OTHER_NEEDS))
  if (unknown.length > 0) throw new Error(`${seed.name}: unknown required_info ${unknown.join(', ')}`)
  const needs = seed.required_info.filter((item) => item in NEEDS).map((item) => NEEDS[item])
  const notes = notesOf(seed)

  return {
    slug: slugOf(seed.name),
    name: seed.name,
    domains: [seed.domain],
    category: seed.category,
    jurisdictions: ['US'],
    channels,
    ...(needs.length > 0 ? { identifiers_needed: needs } : {}),
    ...(seed.estimated_days ? { expected_days: seed.estimated_days } : {}),
    ...(notes ? { notes } : {}),
    verification: { status: 'unverified', origin: ORIGIN },
  }
}

const entries = seedBrokers.map(entryOf)

const taken = new Set(readdirSync(outDir).filter((name) => !name.startsWith('us-')))
const slugs = new Set()
for (const entry of entries) {
  if (slugs.has(entry.slug) || taken.has(`${entry.slug}.yaml`)) throw new Error(`Slug used twice: ${entry.slug}`)
  slugs.add(entry.slug)
}

for (const entry of entries) {
  const file = `${entry.slug}.yaml`
  writeFileSync(join(outDir, file), `# registry/brokers/${file}\n${stringify(entry, { lineWidth: 0 })}`)
}

console.log(`Wrote ${entries.length} unverified entries to ${outDir}`)
