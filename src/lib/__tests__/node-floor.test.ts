import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MINIMUM_NODE, nodeProblem } from '../node-floor'

const ROOT = resolve(__dirname, '..', '..', '..')

describe('nodeProblem', () => {
  it('accepts the minimum and anything newer', () => {
    for (const version of ['24.15.0', '24.15.1', '24.23.0', '24.100.0', '25.0.0', '26.1.0', 'v24.15.0', '24.15.0-nightly2026']) {
      expect(nodeProblem(version), version).toBeNull()
    }
  })

  it('refuses anything older, naming the version needed and the one found', () => {
    for (const version of ['24.14.9', '24.14.0', '24.9.0', '24.0.0', '22.20.0', '20.9.0', '18.0.0', 'v24.14.1']) {
      const problem = nodeProblem(version)
      expect(problem, version).toContain('Node.js 24.15 or later is needed')
      expect(problem, version).toContain(version.replace(/^v/, ''))
    }
  })

  it('refuses a version it cannot read, rather than guess', () => {
    for (const version of ['', 'latest', '24', 'x.y.z']) {
      expect(nodeProblem(version), version).toContain('Node.js 24.15 or later is needed')
    }
  })

  it('accepts the Node.js these tests run on', () => {
    expect(nodeProblem(process.versions.node)).toBeNull()
  })

  it('is the minimum package.json states, and the one the CI job for the minimum installs', () => {
    const engines = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { engines: { node: string } }).engines
    expect(engines.node).toBe(`>=${MINIMUM_NODE.major}.${MINIMUM_NODE.minor}`)
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
    expect(workflow).toContain(`node-version: ${MINIMUM_NODE.major}.${MINIMUM_NODE.minor}.0\n`)
  })
})
