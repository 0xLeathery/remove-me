/**
 * The registry's link check: asks for every address the registry relies on
 * and says which still answer.
 *
 *   node scripts/registry-links.mjs                        # ./registry
 *   node scripts/registry-links.mjs --registry some/dir    # another registry folder
 *
 * It is run by the scheduled workflow `.github/workflows/registry-links.yml`
 * (weekly, and on demand), and by nothing else: not by `npm test`,
 * `npm run e2e`, `npm run build` or the ordinary CI workflow. Its own tests
 * (`src/lib/registry/__tests__/links-script.test.ts`) run it against a
 * server on this machine only.
 *
 * What it asks for: each verified broker entry's `source_url` and the link
 * of each of its web forms, and every web address in the rule packs (the
 * regulator's pages and form, the one-off actions and their sources).
 * Unverified entries are names to check and nothing more; none of their
 * addresses are asked for.
 *
 * How it asks:
 * - It says who it is: a User-Agent that names this project's link check
 *   and its repository, never a browser's. It sends no cookies (none are
 *   kept), no referrer and nothing about anyone.
 * - `GET`, following up to 10 redirects; the body is not read.
 * - One address at a time, with a pause between two requests to the same
 *   host (`--delay-ms`, 3 seconds unless given).
 * - Only `https:` addresses, and `http:` to this machine (for its tests).
 *
 * What it says, address by address:
 * - `ok`: an answer of 2xx, after any redirects.
 * - `could not check`: refused to automated clients (401, 403, 429), or
 *   anything else that does not show the page is gone (a server error, a
 *   time-out, a refused connection, a certificate problem, too many
 *   redirects). Someone should look; the job does not fail for it.
 * - `gone`: the host does not exist (DNS: no such name), or the server
 *   says the page does not exist (404, 410). A `gone` is asked once more
 *   after a pause before it is reported.
 *
 * The results are written as a table to the job summary
 * (`$GITHUB_STEP_SUMMARY`, or `--summary <file>`) and to the output. The
 * exit code is 1 when any address is gone, and 0 otherwise.
 */
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { lookup as dnsLookup } from 'node:dns'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPOSITORY = 'https://github.com/0xLeathery/remove-me'
const MAX_REDIRECTS = 10
const DNS_GONE = new Set(['ENOTFOUND'])

/** The repository this check belongs to: the one the workflow runs in, or this project's. */
export function repositoryUrl(env = process.env) {
  return env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}` : REPOSITORY
}

/** How the check names itself to every server it asks. */
export function userAgent(env = process.env) {
  return `remove-me-registry-link-check/1.0 (+${repositoryUrl(env)})`
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** Whether an address may be asked for: `https:`, or `http:` to this machine. */
export function allowedAddress(address) {
  let url
  try {
    url = new URL(address)
  } catch {
    return false
  }
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname))
}

function webAddresses(value, found = []) {
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value.trim())) found.push(value.trim())
  } else if (Array.isArray(value)) {
    for (const item of value) webAddresses(item, found)
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) webAddresses(item, found)
  }
  return found
}

function yamlFiles(dir) {
  try {
    return readdirSync(dir)
      .filter((name) => /\.ya?ml$/.test(name))
      .sort()
      .map((name) => join(dir, name))
  } catch {
    return []
  }
}

/**
 * The addresses to ask for, each once, with what uses it.
 *
 * @returns `[{ url, usedBy: string[] }]` in the order first met
 */
export function registryTargets(registryDir) {
  const targets = new Map()
  const add = (url, usedBy) => {
    const entry = targets.get(url) ?? { url, usedBy: [] }
    if (!entry.usedBy.includes(usedBy)) entry.usedBy.push(usedBy)
    targets.set(url, entry)
  }

  for (const file of yamlFiles(join(registryDir, 'brokers'))) {
    const entry = parse(readFileSync(file, 'utf8'))
    if (!entry || entry.verification?.status !== 'verified') continue
    const slug = String(entry.slug ?? file)
    if (typeof entry.verification.source_url === 'string') add(entry.verification.source_url, `${slug}: source`)
    for (const channel of Array.isArray(entry.channels) ? entry.channels : []) {
      if (channel?.type === 'web_form' && typeof channel.url === 'string') add(channel.url, `${slug}: web form`)
    }
  }
  for (const file of yamlFiles(join(registryDir, 'rules'))) {
    const pack = parse(readFileSync(file, 'utf8'))
    const regime = String(pack?.regime ?? file)
    for (const url of webAddresses(pack)) add(url, `rules ${regime}`)
  }
  return [...targets.values()]
}

/** What one answer, or one failure to get one, means for the address. */
export function classify(outcome) {
  if (outcome.error) {
    if (DNS_GONE.has(outcome.error)) return { result: 'gone', detail: 'no such host (DNS)' }
    return { result: 'could not check', detail: outcome.detail ?? outcome.error }
  }
  const status = outcome.status
  if (status >= 200 && status < 300) return { result: 'ok', detail: String(status) }
  if (status === 404 || status === 410) return { result: 'gone', detail: String(status) }
  if (status === 401 || status === 403 || status === 429) {
    return { result: 'could not check', detail: `${status}: refused to automated clients` }
  }
  return { result: 'could not check', detail: String(status) }
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

/**
 * Asks for one address once, with no redirects followed.
 *
 * @returns `{ status, location }` or `{ error, detail }`
 */
function askOnce(url, { timeoutMs, lookup, agentHeaders }) {
  return new Promise((resolveAsk) => {
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest
    let settled = false
    const done = (outcome) => {
      if (settled) return
      settled = true
      resolveAsk(outcome)
    }
    const req = send(
      url,
      {
        method: 'GET',
        headers: agentHeaders,
        timeout: timeoutMs,
        // A new connection every time: nothing is kept from one server to the next.
        agent: false,
        ...(lookup ? { lookup } : {}),
      },
      (res) => {
        done({ status: res.statusCode ?? 0, location: res.headers.location })
        // The body is not wanted.
        res.destroy()
      }
    )
    req.on('timeout', () => {
      req.destroy()
      done({ error: 'ETIMEDOUT', detail: `no answer within ${Math.round(timeoutMs / 1000)} s` })
    })
    req.on('error', (error) => done({ error: error.code ?? 'ERROR', detail: error.code ?? error.message }))
    req.end()
  })
}

/**
 * Asks for each address in turn, following redirects, and says what each
 * answered.
 *
 * @param targets from `registryTargets`
 * @param options.delayMs the pause between two requests to the same host
 * @param options.timeoutMs how long one request may take
 * @param options.lookup a DNS lookup in place of the system's (tests only)
 * @param options.env where the repository's address is read from
 * @param options.log called with a line for each address, as it is done
 */
export async function checkLinks(targets, options = {}) {
  const { delayMs = 3000, timeoutMs = 20_000, lookup, env = process.env, log = () => {} } = options
  const agentHeaders = { 'user-agent': userAgent(env), accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }
  const lastAsked = new Map()

  const politely = async (url) => {
    const last = lastAsked.get(url.host)
    if (last !== undefined) {
      const wait = last + delayMs - Date.now()
      if (wait > 0) await sleep(wait)
    }
    try {
      return await askOnce(url, { timeoutMs, lookup: lookup ?? dnsLookup, agentHeaders })
    } finally {
      lastAsked.set(url.host, Date.now())
    }
  }

  const follow = async (address) => {
    if (!allowedAddress(address)) return { outcome: { error: 'NOT_ALLOWED', detail: 'not an https address' }, finalUrl: address }
    let url = new URL(address)
    for (let hop = 0; ; hop += 1) {
      if (!allowedAddress(url.href)) return { outcome: { error: 'NOT_ALLOWED', detail: `redirected to an address that is not https: ${url.href}` }, finalUrl: url.href }
      const outcome = await politely(url)
      if (outcome.error || outcome.status < 300 || outcome.status >= 400 || !outcome.location) {
        return { outcome, finalUrl: url.href }
      }
      if (hop === MAX_REDIRECTS) return { outcome: { error: 'TOO_MANY_REDIRECTS', detail: `more than ${MAX_REDIRECTS} redirects` }, finalUrl: url.href }
      url = new URL(outcome.location, url)
    }
  }

  const results = []
  for (const target of targets) {
    let asked = await follow(target.url)
    let verdict = classify(asked.outcome)
    if (verdict.result === 'gone') {
      // Once more, after a pause, before an address is reported gone.
      asked = await follow(target.url)
      verdict = classify(asked.outcome)
    }
    const redirected = allowedAddress(target.url) && asked.finalUrl !== new URL(target.url).href ? asked.finalUrl : null
    const row = { ...target, ...verdict, redirectedTo: redirected }
    results.push(row)
    log(`${row.result.padEnd(15)} ${row.url} (${row.detail}${redirected ? `, now at ${redirected}` : ''})`)
  }
  return results
}

const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ')

/** The results as a Markdown table for the job summary, with a count of each result above it. */
export function summaryTable(results) {
  const count = (result) => results.filter((row) => row.result === result).length
  const order = { gone: 0, 'could not check': 1, ok: 2 }
  const sorted = [...results].sort((a, b) => order[a.result] - order[b.result])
  return [
    '## Registry link check',
    '',
    `${count('ok')} ok, ${count('could not check')} could not check, ${count('gone')} gone, of ${results.length} addresses.`,
    '',
    '"Could not check" includes servers that refuse automated clients (401, 403, 429); look at those by hand. Only "gone" (no such host, 404, 410) fails the job.',
    '',
    '| Result | Address | Used by | Detail |',
    '| --- | --- | --- | --- |',
    ...sorted.map(
      (row) =>
        `| ${cell(row.result)} | ${cell(row.url)} | ${cell(row.usedBy.join('; '))} | ${cell(row.detail)}${row.redirectedTo ? cell(`; now at ${row.redirectedTo}`) : ''} |`
    ),
    '',
  ].join('\n')
}

function argument(args, name) {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args[at + 1]
}

async function main(args) {
  const registryDir = resolve(argument(args, '--registry') ?? join(ROOT, 'registry'))
  const summary = argument(args, '--summary') ?? process.env.GITHUB_STEP_SUMMARY
  const delayMs = Number(argument(args, '--delay-ms') ?? 3000)
  const timeoutMs = Number(argument(args, '--timeout-ms') ?? 20_000)

  const targets = registryTargets(registryDir)
  console.log(`Checking ${targets.length} addresses from ${registryDir} as "${userAgent()}"`)
  const results = await checkLinks(targets, { delayMs, timeoutMs, log: (line) => console.log(line) })
  const table = summaryTable(results)
  if (summary) appendFileSync(summary, table)
  else console.log(`\n${table}`)

  const gone = results.filter((row) => row.result === 'gone')
  if (gone.length > 0) {
    console.error(`${gone.length} ${gone.length === 1 ? 'address is' : 'addresses are'} gone.`)
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2))
}
