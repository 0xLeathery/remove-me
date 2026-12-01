/**
 * `npm run registry:check`: every problem in every file, not just the first,
 * and a failing exit code when there is one.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkRegistry, registryDir } from '../load'

function entry(slug: string, domain: string, jurisdictions = 'AU'): string {
  return [
    `slug: ${slug}`,
    'name: Example Broker',
    `domains: [${domain}]`,
    'category: marketing',
    `jurisdictions: [${jurisdictions}]`,
    'channels:',
    '  - type: post',
    '    address: PO Box 1',
    'honours: [stop_marketing]',
    'verification:',
    '  status: verified',
    '  last_verified: 2026-12-01',
    '  source_url: https://example.test/privacy',
    '  method: Read by a person.',
    '',
  ].join('\n')
}

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-registry-check-'))
  mkdirSync(join(dir, 'brokers'))
  cpSync(join(registryDir(), 'rules'), join(dir, 'rules'), { recursive: true })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function write(name: string, content: string): void {
  writeFileSync(join(dir, 'brokers', name), content)
}

describe('checkRegistry', () => {
  it('finds nothing wrong with the registry shipped with the app', () => {
    const result = checkRegistry()
    expect(result.problems).toEqual([])
    expect(result.brokers).toBeGreaterThanOrEqual(2)
    expect(result.rules).toBe(1)
  })

  it('reports every broken file, not only the first', () => {
    write('a-broker.yaml', entry('a-broker', 'a.example.test').replace('https://', 'http://'))
    write('b-broker.yaml', entry('b-broker', 'b.example.test'))
    write('c-broker.yaml', 'slug: [unclosed')
    const { problems, brokers } = checkRegistry(dir)
    expect(problems.map((problem) => problem.file)).toEqual([
      join(dir, 'brokers', 'a-broker.yaml'),
      join(dir, 'brokers', 'c-broker.yaml'),
    ])
    expect(brokers).toBe(1)
  })

  it('reports a file whose name is not its slug', () => {
    write('other-name.yaml', entry('example-broker', 'example.test'))
    expect(checkRegistry(dir).problems).toEqual([
      { file: join(dir, 'brokers', 'other-name.yaml'), problem: 'the file name must be example-broker.yaml' },
    ])
  })

  it('reports a domain that two entries claim, whatever its capitals', () => {
    write('a-broker.yaml', entry('a-broker', 'example.test'))
    write('b-broker.yaml', entry('b-broker', 'Example.TEST'))
    const { problems } = checkRegistry(dir)
    expect(problems).toHaveLength(1)
    expect(problems[0].file).toBe(join(dir, 'brokers', 'b-broker.yaml'))
    expect(problems[0].problem).toMatch(/example\.test.*a-broker\.yaml/)
  })

  it('accepts one domain in two entries for different countries', () => {
    write('a-broker.yaml', entry('a-broker', 'example.test', 'AU'))
    write('b-broker.yaml', entry('b-broker', 'example.test', 'US'))
    expect(checkRegistry(dir).problems).toEqual([])
  })

  it('reports a domain shared by two entries that have a country in common', () => {
    write('a-broker.yaml', entry('a-broker', 'example.test', 'AU, NZ'))
    write('b-broker.yaml', entry('b-broker', 'example.test', 'US, NZ'))
    expect(checkRegistry(dir).problems.map((problem) => problem.problem)).toEqual([
      'the domain example.test already belongs to a-broker.yaml',
    ])
  })

  it('reports a slug that two files give', () => {
    // Only possible when one of the two also has the wrong file name.
    write('a-broker.yaml', entry('a-broker', 'a.example.test'))
    write('b-broker.yaml', entry('a-broker', 'b.example.test'))
    const problems = checkRegistry(dir).problems.map((problem) => problem.problem)
    expect(problems).toContain('the slug a-broker is already used by a-broker.yaml')
  })

  it('reports a missing folder', () => {
    rmSync(join(dir, 'rules'), { recursive: true })
    expect(checkRegistry(dir).problems).toEqual([{ file: join(dir, 'rules'), problem: 'the folder is missing' }])
  })
})

describe('scripts/registry-check.mjs', () => {
  const script = join(process.cwd(), 'scripts', 'registry-check.mjs')
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: process.cwd() })

  it('passes on the registry shipped with the app', () => {
    const result = run()
    expect(result.stderr).toBe('')
    expect(result.stdout).toMatch(/^Registry OK: \d+ brokers, 1 rule pack/)
    expect(result.status).toBe(0)
  })

  it('fails on a broken file and names it', () => {
    write('a-broker.yaml', entry('a-broker', 'example.test'))
    write('b-broker.yaml', entry('b-broker', 'example.test').replace('status: verified', 'status: probably'))
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(join(dir, 'brokers', 'b-broker.yaml'))
    expect(result.stderr).toMatch(/1 problem/)
  })
})
