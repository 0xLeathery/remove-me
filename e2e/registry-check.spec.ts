/**
 * M2 runtime checklist B-R8: `npm run registry:check` passes on the registry
 * as shipped, and fails on a copy with one deliberately broken file.
 *
 * No server and no browser: the command is run as a person or CI would.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { REPO_ROOT, evidence, fixEvidence } from './support/app'

function check(...args: string[]) {
  const command = ['run', 'registry:check', ...(args.length > 0 ? ['--', ...args] : [])]
  const result = spawnSync('npm', command, { cwd: REPO_ROOT, encoding: 'utf8' })
  return {
    line: `npm ${command.join(' ')}`,
    status: result.status,
    output: `${result.stdout}${result.stderr}`.trim(),
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

test('B-R8: registry:check passes on the shipped registry and fails on a deliberately broken file', () => {
  const lines: string[] = []
  const record = (run: ReturnType<typeof check>) => {
    lines.push(`$ ${run.line}`, run.output, `exit code: ${run.status}`, '')
  }

  // As shipped: 13 verified entries, 59 unverified, 1 rule pack.
  const shipped = check()
  record(shipped)
  expect(shipped.status).toBe(0)
  expect(shipped.stdout).toMatch(/Registry OK: 72 brokers, 1 rule pack/)

  const copy = mkdtempSync(join(tmpdir(), 'remove-me-registry-broken-'))
  try {
    cpSync(join(REPO_ROOT, 'registry'), copy, { recursive: true })
    const brokers = join(copy, 'brokers')

    // The copy itself is sound.
    const sound = check(copy)
    record(sound)
    expect(sound.status).toBe(0)

    // 1. A contact detail under a key the schema does not know.
    const experian = join(brokers, 'experian-au.yaml')
    const original = readFileSync(experian, 'utf8')
    writeFileSync(experian, `${original}privacy_email: someone@example.test\n`)
    const unknownKey = check(copy)
    record(unknownKey)
    expect(unknownKey.status).toBe(1)
    expect(unknownKey.stderr).toContain(experian)
    expect(unknownKey.stderr).toContain('privacy_email')
    expect(unknownKey.stderr).toMatch(/Registry check failed: 1 problem/)

    // 2. A verified entry with no source to show for it, and a second entry
    //    claiming another's domain in the same country, in one run: both are
    //    reported. (The same domain in an entry for another country is fine.)
    writeFileSync(experian, original.replace(/^ {2}source_url: .*\n/m, ''))
    writeFileSync(
      join(brokers, 'quantium-au.yaml'),
      readFileSync(join(brokers, 'quantium-au.yaml'), 'utf8').replace('[quantium.com]', '[EQUIFAX.com.au]')
    )
    const two = check(copy)
    record(two)
    expect(two.status).toBe(1)
    expect(two.stderr).toContain('source_url')
    expect(two.stderr).toMatch(/the domain equifax\.com\.au already belongs to equifax-marketing-au\.yaml/)
    expect(two.stderr).toMatch(/Registry check failed: 2 problems/)

    // 3. A file that is not named after its slug.
    writeFileSync(experian, original)
    cpSync(join(REPO_ROOT, 'registry', 'brokers', 'quantium-au.yaml'), join(brokers, 'quantium-au.yaml'))
    cpSync(join(brokers, 'us-pipl.yaml'), join(brokers, 'pipl-copy.yaml'))
    const misnamed = check(copy)
    record(misnamed)
    expect(misnamed.status).toBe(1)
    expect(misnamed.stderr).toContain('pipl-copy.yaml')

    // 4. An entry nobody has checked that carries a way to reach the company.
    rmSync(join(brokers, 'pipl-copy.yaml'))
    const pipl = join(brokers, 'us-pipl.yaml')
    writeFileSync(
      pipl,
      `${readFileSync(pipl, 'utf8')}channels:\n  - type: email\n    address: someone@example.test\n`
    )
    const unchecked = check(copy)
    record(unchecked)
    expect(unchecked.status).toBe(1)
    expect(unchecked.stderr).toContain(pipl)
    expect(unchecked.stderr).toContain('An unverified entry may not carry `channels`')
    expect(unchecked.stderr).toMatch(/Registry check failed: 1 problem/)
    writeFileSync(
      fixEvidence('I2-registry-check-rejects-unverified-channel.log'),
      [`$ ${unchecked.line}`, unchecked.output, `exit code: ${unchecked.status}`, ''].join('\n')
    )
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }

  // The shipped registry was not touched by any of this.
  const after = check()
  expect(after.status).toBe(0)

  writeFileSync(evidence('B-R8-registry-check.log'), lines.join('\n'))
})
