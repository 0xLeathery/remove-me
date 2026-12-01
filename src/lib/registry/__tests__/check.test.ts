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

/** An entry nobody has checked: which company it is, and nothing else. */
function unverifiedEntry(slug: string, domain: string): string {
  return [
    `slug: ${slug}`,
    'name: Unchecked Broker',
    `domains: [${domain}]`,
    'category: people_search',
    'jurisdictions: [US]',
    'verification:',
    '  status: unverified',
    '  origin: Imported from an old list. Never checked.',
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

  it('accepts an unverified entry that is a name to check and nothing more', () => {
    write('us-unchecked.yaml', unverifiedEntry('us-unchecked', 'unchecked.example.test'))
    expect(checkRegistry(dir)).toEqual({ problems: [], brokers: 1, rules: 1 })
  })

  it('reports an unverified entry that carries a contact detail or a claim nobody checked', () => {
    const base = unverifiedEntry('us-unchecked', 'unchecked.example.test')
    const additions: Record<string, string> = {
      channels: 'channels:\n  - type: email\n    address: privacy@example.test\n',
      honours: 'honours: [stop_marketing]\n',
      identifiers_needed: 'identifiers_needed: [name, email]\n',
      expected_days: 'expected_days: 3\n',
      limits: 'limits:\n  - Only by post.\n',
      notes: 'notes: Call 1-800-555-0100 during business hours.\n',
      legal_name: 'legal_name: Unchecked Broker LLC\n',
    }
    for (const [key, addition] of Object.entries(additions)) {
      write('us-unchecked.yaml', `${base}${addition}`)
      const { problems, brokers } = checkRegistry(dir)
      expect(brokers, key).toBe(0)
      expect(problems, key).toHaveLength(1)
      expect(problems[0].file, key).toBe(join(dir, 'brokers', 'us-unchecked.yaml'))
      expect(problems[0].problem, key).toContain(key)
      expect(problems[0].problem, key).toMatch(/unverified entry/)
    }
  })

  it('accepts the made-up brokers the tests use, kinds, note and all', () => {
    cpSync(join(process.cwd(), 'test-fixtures', 'registry', 'brokers'), join(dir, 'brokers'), { recursive: true })
    const result = checkRegistry(dir)
    expect(result.problems).toEqual([])
    expect(result.brokers).toBe(2)
  })

  it('reports a channel that takes a kind the entry does not honour', () => {
    // The entry honours stop-marketing only; its one channel says it takes access as well.
    write('a-broker.yaml', entry('a-broker', 'a.example.test').replace('    address: PO Box 1', '    address: PO Box 1\n    kinds: [stop_marketing, access]'))
    const { problems, brokers } = checkRegistry(dir)
    expect(brokers).toBe(0)
    expect(problems).toHaveLength(1)
    expect(problems[0].file).toBe(join(dir, 'brokers', 'a-broker.yaml'))
    expect(problems[0].problem).toMatch(/channels\[0\]\.kinds/)
    expect(problems[0].problem).toMatch(/`access`.*`honours` does not list/)
  })

  it('reports a kind the entry honours that no channel takes, and two web forms that could take the same kind', () => {
    const forms = (first: string, second: string) =>
      entry('a-broker', 'a.example.test')
        .replace('honours: [stop_marketing]', 'honours: [stop_marketing, access]')
        .replace(
          '  - type: post\n    address: PO Box 1',
          [
            '  - type: web_form',
            '    url: https://a.example.test/one',
            first,
            '  - type: web_form',
            '    url: https://a.example.test/two',
            second,
          ]
            .filter((line) => line.length > 0)
            .join('\n')
        )

    // Each form takes one kind: sound.
    write('a-broker.yaml', forms('    kinds: [stop_marketing]', '    kinds: [access]'))
    expect(checkRegistry(dir).problems).toEqual([])

    // Both take stop-marketing, and nothing takes access.
    write('a-broker.yaml', forms('    kinds: [stop_marketing]', '    kinds: [stop_marketing]'))
    const { problems } = checkRegistry(dir)
    expect(problems).toHaveLength(1)
    expect(problems[0].problem).toMatch(/honours `access`, and no channel takes it/)
    expect(problems[0].problem).toMatch(/More than one web form could take `stop_marketing`/)

    // Neither says: either could take either kind.
    write('a-broker.yaml', forms('', ''))
    expect(checkRegistry(dir).problems[0].problem).toMatch(/More than one web form could take/)
  })

  it('reports a note about a form that carries a link', () => {
    write(
      'a-broker.yaml',
      entry('a-broker', 'a.example.test').replace(
        '  - type: post\n    address: PO Box 1',
        '  - type: web_form\n    url: https://a.example.test/form\n    form_note: See https://a.example.test/help first.'
      )
    )
    expect(checkRegistry(dir).problems[0].problem).toMatch(/form_note/)
    expect(checkRegistry(dir).problems[0].problem).toMatch(/plain text: no link/)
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

  it('fails on an unverified file that carries a channel', () => {
    write(
      'us-unchecked.yaml',
      `${unverifiedEntry('us-unchecked', 'unchecked.example.test')}channels:\n  - type: web_form\n    url: https://unchecked.example.test/opt-out\n`
    )
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(join(dir, 'brokers', 'us-unchecked.yaml'))
    expect(result.stderr).toContain('channels')
    expect(result.stderr).toMatch(/Registry check failed: 1 problem/)
  })

  it('fails on an unverified file with a phone number in its origin, or a web or email address in its name', () => {
    const base = unverifiedEntry('us-unchecked', 'unchecked.example.test')
    for (const [field, file] of [
      ['verification.origin', base.replace('Never checked.', 'Never checked. Call 1-800-555-0100.')],
      ['name', base.replace('name: Unchecked Broker', 'name: Unchecked Broker (www.unchecked.example.test)')],
      ['name', base.replace('name: Unchecked Broker', 'name: Unchecked Broker <optout@unchecked.example.test>')],
    ] as const) {
      write('us-unchecked.yaml', file)
      const result = run(dir)
      expect(result.status, file).toBe(1)
      expect(result.stderr, file).toContain(join(dir, 'brokers', 'us-unchecked.yaml'))
      expect(result.stderr, file).toContain(field)
      expect(result.stderr, file).toMatch(/Registry check failed: 1 problem/)
    }
  })
})
