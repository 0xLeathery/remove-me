import { join, sep } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkStartup, dataDirProblem } from '../startup'

const saved = { ...process.env }

afterEach(() => {
  process.env = { ...saved }
  vi.restoreAllMocks()
})

describe('dataDirProblem', () => {
  it('refuses a data directory inside the standalone build folder', () => {
    for (const dir of [
      join(sep, 'srv', 'remove-me', '.next', 'standalone', 'data'),
      join(sep, 'srv', 'remove-me', '.next', 'standalone'),
      join(sep, 'srv', 'remove-me', '.next', 'standalone', 'deep', 'er', 'data'),
    ]) {
      expect(dataDirProblem(dir), dir).toMatch(/\.next.standalone/)
    }
  })

  it('accepts a data directory anywhere else', () => {
    for (const dir of [
      join(sep, 'srv', 'remove-me', 'data'),
      join(sep, 'data'),
      join(sep, 'srv', 'standalone', 'data'),
      join(sep, 'srv', '.next', 'data'),
      join(sep, 'srv', '.next-standalone', 'data'),
    ]) {
      expect(dataDirProblem(dir), dir).toBeNull()
    }
  })
})

describe('checkStartup', () => {
  it('reports a fatal problem when the default data directory falls inside the build', () => {
    delete process.env.REMOVE_ME_DATA_DIR
    vi.spyOn(process, 'cwd').mockReturnValue(join(sep, 'srv', 'remove-me', '.next', 'standalone'))
    const result = checkStartup()
    expect(result.fatal).toMatch(/REMOVE_ME_DATA_DIR/)
    expect(result.fatal).toMatch(/npm start/)
  })

  it('reports nothing for a normal start', () => {
    process.env.REMOVE_ME_DATA_DIR = join(sep, 'srv', 'remove-me', 'data')
    delete process.env.REMOVE_ME_ALLOWED_HOSTS
    expect(checkStartup()).toEqual({ fatal: null, warnings: [] })
  })

  it('warns about allowed-hosts entries that can never match, naming each', () => {
    process.env.REMOVE_ME_DATA_DIR = join(sep, 'srv', 'remove-me', 'data')
    process.env.REMOVE_ME_ALLOWED_HOSTS = 'nas.home.arpa, http://pi.local, *.home.arpa, nas.home.arpa:8443'
    const { fatal, warnings } = checkStartup()
    expect(fatal).toBeNull()
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain('"http://pi.local"')
    expect(warnings[1]).toContain('"*.home.arpa"')
    expect(warnings.join('\n')).toContain('REMOVE_ME_ALLOWED_HOSTS')
  })
})
