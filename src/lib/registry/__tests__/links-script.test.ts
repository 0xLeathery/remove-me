/**
 * `scripts/registry-links.mjs`, the registry's link check, run against a
 * server on this machine only. No test here asks for an address of the real
 * registry, or any address off this machine: the one name that "does not
 * exist" is answered by a stand-in for DNS, not by a DNS server.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

type Target = { url: string; usedBy: string[] }
type Row = Target & { result: string; detail: string; redirectedTo: string | null }
interface LinkScript {
  userAgent(env?: Record<string, string | undefined>): string
  allowedAddress(address: string): boolean
  registryTargets(dir: string): Target[]
  classify(outcome: { status?: number; error?: string; detail?: string }): { result: string; detail: string }
  checkLinks(targets: Target[], options?: Record<string, unknown>): Promise<Row[]>
  summaryTable(results: Row[]): string
}

const SCRIPT = join(process.cwd(), 'scripts', 'registry-links.mjs')
const links = (await import(/* @vite-ignore */ SCRIPT)) as LinkScript

/** What the server was asked: the path, when, and the headers. */
const seen: { path: string; at: number; headers: IncomingHttpHeaders }[] = []
let server: Server
let base: string

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ path: req.url ?? '', at: Date.now(), headers: req.headers })
    const send = (status: number, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'text/html', ...headers })
      res.end('<p>A page.</p>')
    }
    switch (req.url) {
      case '/ok':
        // A cookie the check must not send back.
        return send(200, { 'set-cookie': 'tracker=abc123; Path=/' })
      case '/moved':
        return send(301, { location: '/ok', 'set-cookie': 'tracker=moved; Path=/' })
      case '/moved-twice':
        return send(302, { location: '/moved' })
      case '/loop':
        return send(302, { location: '/loop' })
      case '/unauthorised':
        return send(401)
      case '/forbidden':
        return send(403)
      case '/slow-down':
        return send(429)
      case '/missing':
        return send(404)
      case '/withdrawn':
        return send(410)
      case '/broken':
        return send(500)
      case '/off-site':
        return send(301, { location: 'http://elsewhere.example.test/page' })
      default:
        return send(404)
    }
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise((resolveClose) => server.close(resolveClose))
})

beforeEach(() => {
  seen.length = 0
})

/** A stand-in for DNS: the test's one host that does not exist, and nothing else is ever looked up. */
function lookup(hostname: string, _options: unknown, callback: (...args: unknown[]) => void): void {
  const error = Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND', hostname })
  callback(error)
}

const target = (path: string): Target => ({ url: `${base}${path}`, usedBy: ['a test'] })
const check = (targets: Target[], options: Record<string, unknown> = {}) =>
  links.checkLinks(targets, { delayMs: 0, timeoutMs: 5000, lookup, env: {}, ...options })

describe('what the check says about each address', () => {
  it('says "ok" for a page that answers, also after redirects, and names where it moved', async () => {
    const [ok, moved, twice] = await check([target('/ok'), target('/moved'), target('/moved-twice')])
    expect(ok).toMatchObject({ result: 'ok', detail: '200', redirectedTo: null })
    expect(moved).toMatchObject({ result: 'ok', detail: '200', redirectedTo: `${base}/ok` })
    expect(twice).toMatchObject({ result: 'ok', redirectedTo: `${base}/ok` })
  })

  it('says "could not check" for a server that refuses automated clients, and for anything else that is not "gone"', async () => {
    const rows = await check([
      target('/unauthorised'),
      target('/forbidden'),
      target('/slow-down'),
      target('/broken'),
      target('/loop'),
    ])
    expect(rows.map((row) => [row.result, row.detail])).toEqual([
      ['could not check', '401: refused to automated clients'],
      ['could not check', '403: refused to automated clients'],
      ['could not check', '429: refused to automated clients'],
      ['could not check', '500'],
      ['could not check', 'more than 10 redirects'],
    ])
  })

  it('says "gone" for 404, 410 and a host that does not exist, after asking a second time', async () => {
    const rows = await check([target('/missing'), target('/withdrawn'), { url: 'https://no-such-host.example.test/privacy', usedBy: ['a test'] }])
    expect(rows.map((row) => [row.result, row.detail])).toEqual([
      ['gone', '404'],
      ['gone', '410'],
      ['gone', 'no such host (DNS)'],
    ])
    expect(seen.map((request) => request.path)).toEqual(['/missing', '/missing', '/withdrawn', '/withdrawn'])
  })

  it('asks for nothing but https, and http on this machine: not an address another server redirects it to', async () => {
    expect(links.allowedAddress('https://example.test/a')).toBe(true)
    expect(links.allowedAddress(`${base}/ok`)).toBe(true)
    expect(links.allowedAddress('http://example.test/a')).toBe(false)
    expect(links.allowedAddress('ftp://example.test/a')).toBe(false)
    expect(links.allowedAddress('not an address')).toBe(false)

    const [offSite, plain] = await check([target('/off-site'), { url: 'http://example.test/a', usedBy: ['a test'] }])
    expect(offSite).toMatchObject({ result: 'could not check' })
    expect(offSite.detail).toMatch(/not https/)
    expect(plain).toMatchObject({ result: 'could not check', detail: 'not an https address' })
    expect(seen.map((request) => request.path)).toEqual(['/off-site'])
  })
})

describe('how the check asks', () => {
  it('names itself and its repository, sends no cookie, no referrer and nothing else about anyone', async () => {
    await check([target('/ok'), target('/moved'), target('/ok')], {
      env: { GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'someone/remove-me' },
    })
    expect(seen).toHaveLength(4)
    for (const request of seen) {
      expect(request.headers['user-agent']).toBe('remove-me-registry-link-check/1.0 (+https://github.com/someone/remove-me)')
      expect(request.headers.cookie).toBeUndefined()
      expect(request.headers.referer).toBeUndefined()
      expect(request.headers.authorization).toBeUndefined()
      expect(Object.keys(request.headers).sort()).toEqual(['accept', 'connection', 'host', 'user-agent'])
    }
    // Not a browser's.
    expect(seen[0].headers['user-agent']).not.toMatch(/Mozilla|Chrome|Safari/)
    // Outside the workflow, it names the project's own repository.
    expect(links.userAgent({})).toMatch(/^remove-me-registry-link-check\/1\.0 \(\+https:\/\/github\.com\/[^/]+\/remove-me\)$/)
  })

  it('waits between two requests to the same host', async () => {
    await check([target('/ok'), target('/forbidden'), target('/moved')], { delayMs: 300 })
    const times = seen.map((request) => request.at)
    expect(times).toHaveLength(4)
    for (let index = 1; index < times.length; index += 1) {
      expect(times[index] - times[index - 1], seen[index].path).toBeGreaterThanOrEqual(290)
    }
  })
})

describe('where it runs', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it('is run by its own scheduled workflow only: weekly and on demand, never on a push or a pull request', () => {
    const workflow = read('.github/workflows/registry-links.yml')
    expect(workflow).toContain('node scripts/registry-links.mjs')
    const triggers = workflow.slice(workflow.indexOf('\non:'), workflow.indexOf('\npermissions:'))
    expect(triggers).toMatch(/schedule:\n\s+# .*\n\s+- cron: '[^']+'/)
    expect(triggers).toContain('workflow_dispatch:')
    expect(triggers).not.toMatch(/push|pull_request/)
  })

  it('is not in the ordinary CI workflow, nor in any npm script (test, e2e, build and the rest)', () => {
    expect(read('.github/workflows/ci.yml')).not.toContain('registry-links')
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts
    for (const [name, command] of Object.entries(scripts)) expect(command, name).not.toContain('registry-links')
  })
})

describe('what it asks for, and the table it writes', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'remove-me-link-check-'))
    mkdirSync(join(dir, 'brokers'))
    mkdirSync(join(dir, 'rules'))
    return () => rmSync(dir, { recursive: true, force: true })
  })

  function registry(): void {
    writeFileSync(
      join(dir, 'brokers', 'checked-broker.yaml'),
      [
        'slug: checked-broker',
        'name: Checked Broker',
        'domains: [checked.example.test]',
        'category: marketing',
        'jurisdictions: [AU]',
        'channels:',
        '  - type: email',
        '    address: privacy@checked.example.test',
        '  - type: web_form',
        `    url: ${base}/withdrawn`,
        'honours: [stop_marketing]',
        'verification:',
        '  status: verified',
        '  last_verified: 2026-12-01',
        `  source_url: ${base}/ok`,
        '  method: A test.',
        '',
      ].join('\n')
    )
    writeFileSync(
      join(dir, 'brokers', 'unchecked-broker.yaml'),
      [
        'slug: unchecked-broker',
        'name: Unchecked Broker',
        'domains: [unchecked.example.test]',
        'category: people_search',
        'jurisdictions: [US]',
        'verification:',
        '  status: unverified',
        '  origin: A test.',
        '',
      ].join('\n')
    )
    writeFileSync(
      join(dir, 'rules', 'au.yaml'),
      [
        'regime: AU',
        `wording_source: ${base}/moved`,
        'regulator_complaint:',
        `  form_url: ${base}/forbidden`,
        '  source_urls:',
        `    - ${base}/ok`,
        '',
      ].join('\n')
    )
  }

  it('asks for each verified entry’s source and web forms and the rule pack’s pages, each once, and never an unverified entry’s', () => {
    registry()
    expect(links.registryTargets(dir)).toEqual([
      { url: `${base}/ok`, usedBy: ['checked-broker: source', 'rules AU'] },
      { url: `${base}/withdrawn`, usedBy: ['checked-broker: web form'] },
      { url: `${base}/moved`, usedBy: ['rules AU'] },
      { url: `${base}/forbidden`, usedBy: ['rules AU'] },
    ])
  })

  it('run as a script: writes the table to the summary, and fails only because an address is gone', async () => {
    registry()
    const summary = join(dir, 'summary.md')
    // Not spawnSync: the server that answers it runs in this process.
    const run = () =>
      new Promise<{ status: number | null; stderr: string }>((resolveRun) => {
        const child = spawn(
          process.execPath,
          [SCRIPT, '--registry', dir, '--summary', summary, '--delay-ms', '0', '--timeout-ms', '5000'],
          // Nothing of the caller's environment but PATH: no GITHUB_STEP_SUMMARY, no GITHUB_REPOSITORY.
          { env: { PATH: process.env.PATH ?? '' } as unknown as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] }
        )
        let stderr = ''
        child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')))
        child.stdout.resume()
        child.on('close', (status: number | null) => resolveRun({ status, stderr }))
      })

    const failed = await run()
    expect(failed.status).toBe(1)
    expect(failed.stderr).toContain('1 address is gone.')
    const table = readFileSync(summary, 'utf8')
    expect(table).toContain('2 ok, 1 could not check, 1 gone, of 4 addresses.')
    expect(table).toContain('| Result | Address | Used by | Detail |')
    expect(table).toContain(`| gone | ${base}/withdrawn | checked-broker: web form | 410 |`)
    expect(table).toContain(`| could not check | ${base}/forbidden | rules AU | 403: refused to automated clients |`)
    expect(table).toContain(`| ok | ${base}/moved | rules AU | 200; now at ${base}/ok |`)
    // "gone" comes first.
    expect(table.indexOf('| gone |')).toBeLessThan(table.indexOf('| could not check |'))

    // Without the gone address: "could not check" alone does not fail the job.
    const file = join(dir, 'brokers', 'checked-broker.yaml')
    writeFileSync(file, readFileSync(file, 'utf8').replace(`${base}/withdrawn`, `${base}/slow-down`))
    rmSync(summary)
    const passed = await run()
    expect(passed.status).toBe(0)
    expect(readFileSync(summary, 'utf8')).toContain('2 ok, 2 could not check, 0 gone, of 4 addresses.')
  })
})
