/**
 * Project rule: no network calls. Next.js sends anonymous telemetry from
 * `next dev` and `next build` unless NEXT_TELEMETRY_DISABLED is set, so every
 * npm script must reach Next through `scripts/next.mjs`, which sets it.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '..', '..', '..')
const WRAPPER = 'scripts/next.mjs'
const SETS_THE_SWITCH = /^process\.env\.NEXT_TELEMETRY_DISABLED = '1'$/m

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}

const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>

/** The separate commands of one npm script, each as a list of words. */
function commands(script: string): string[][] {
  return script
    .split(/&&|\|\||[;|&]/)
    .map((command) => command.trim().split(/\s+/).filter(Boolean))
    .filter((words) => words.length > 0)
}

/** True for `next`, `./node_modules/.bin/next`, `node_modules/next/dist/bin/next` and the like. */
function isNextCli(word: string): boolean {
  return /(^|[\\/])next(\.cmd|\.js)?$/.test(word)
}

describe('Next.js telemetry is off for every npm script', () => {
  it('no script runs the Next.js CLI except through the wrapper', () => {
    const direct = Object.entries(scripts).flatMap(([name, script]) =>
      commands(script)
        .filter((words) => words.some(isNextCli))
        .map((words) => `${name}: ${words.join(' ')}`)
    )
    expect(direct).toEqual([])
  })

  it('dev and build go through the wrapper', () => {
    for (const name of ['dev', 'build']) {
      const viaWrapper = commands(scripts[name]).filter(
        (words) => words[0] === 'node' && words[1] === WRAPPER
      )
      expect(viaWrapper.map((words) => words[2]), name).toEqual([name])
    }
  })

  it('no script sets a variable inline, which does not work on Windows', () => {
    const inline = Object.entries(scripts).flatMap(([name, script]) =>
      commands(script)
        .filter((words) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]))
        .map((words) => `${name}: ${words.join(' ')}`)
    )
    expect(inline).toEqual([])
  })

  it('the wrapper and the start script set NEXT_TELEMETRY_DISABLED before loading Next.js', () => {
    for (const path of [WRAPPER, 'scripts/start.mjs']) {
      const source = read(path)
      const set = source.search(SETS_THE_SWITCH)
      const load = source.search(/^(?:createRequire\(import\.meta\.url\)|require)\(/m)
      expect(set, `${path} sets the variable`).toBeGreaterThan(-1)
      expect(load, `${path} loads Next.js`).toBeGreaterThan(set)
    }
  })

  it("Next's own `telemetry status` reports Disabled when run through the wrapper", () => {
    // Without the variable in the caller's environment, so only the wrapper can have set it.
    const env = { ...process.env }
    delete env.NEXT_TELEMETRY_DISABLED

    const result = spawnSync(process.execPath, [WRAPPER, 'telemetry', 'status'], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: 60_000,
    })

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toMatch(/Status: .*Disabled/)
    expect(result.stdout).not.toMatch(/Status: .*Enabled/)
  }, 60_000)
})
