import { join, sep } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { defensiveProblem, hardenConnection, type Hardenable } from '../db/defensive'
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

describe('the runtime\'s SQLite', () => {
  /** The connection with the method the runtime has and the installed type definitions do not list yet. */
  const asRuntime = (db: DatabaseSync) => db as unknown as Required<Hardenable>

  it('can be put in defensive mode on this runtime', () => {
    expect(defensiveProblem()).toBeNull()
  })

  it('is reported when it has no way to turn defensive mode on, naming the Node.js version needed', () => {
    // A connection as an older runtime gives it: everything but `enableDefensive`.
    const older = () => {
      const real = new DatabaseSync(':memory:')
      return { exec: (sql: string) => real.exec(sql), prepare: (sql: string) => real.prepare(sql), close: () => real.close() }
    }
    const problem = defensiveProblem(older)
    expect(problem).toMatch(/defensive mode/)
    expect(problem).toMatch(/Node\.js 24\.15 or later/)
    expect(problem).toContain(process.version)
  })

  it('is reported when defensive mode does not take, or the schema stays trusted', () => {
    // `enableDefensive` is there and does nothing.
    const ignores = () => {
      const real = new DatabaseSync(':memory:')
      asRuntime(real).enableDefensive(false)
      return {
        enableDefensive: () => {},
        exec: (sql: string) => real.exec(sql),
        prepare: (sql: string) => real.prepare(sql),
        close: () => real.close(),
      }
    }
    expect(defensiveProblem(ignores)).toMatch(/defensive mode/)

    // The pragma is swallowed.
    const trusting = () => {
      const real = new DatabaseSync(':memory:')
      return {
        enableDefensive: (active: boolean) => asRuntime(real).enableDefensive(active),
        exec: (sql: string) => (sql.includes('trusted_schema') ? undefined : real.exec(sql)),
        prepare: (sql: string) => real.prepare(sql),
        close: () => real.close(),
      }
    }
    expect(defensiveProblem(trusting)).toMatch(/trusted_schema/)
  })

  it('refuses to hand out a connection that cannot be hardened', () => {
    const real = new DatabaseSync(':memory:')
    try {
      expect(() => hardenConnection({ exec: (sql: string) => real.exec(sql), prepare: (sql: string) => real.prepare(sql) })).toThrow(
        /defensive mode/
      )
    } finally {
      real.close()
    }
  })

  it('stops the server when it cannot be made defensive', async () => {
    process.env.REMOVE_ME_DATA_DIR = join(sep, 'srv', 'remove-me', 'data')
    const defensive = await import('../db/defensive')
    vi.spyOn(defensive, 'defensiveProblem').mockReturnValue('No defensive mode here.')
    expect(checkStartup().fatal).toBe('No defensive mode here.')
  })
})

describe('checkStartup', () => {
  it('stops the server on a Node.js older than the minimum, and says that before anything else', async () => {
    // Everything else is wrong too: the first thing said is the Node.js version.
    delete process.env.REMOVE_ME_DATA_DIR
    vi.spyOn(process, 'cwd').mockReturnValue(join(sep, 'srv', 'remove-me', '.next', 'standalone'))
    const floor = await import('../node-floor')
    const asked: string[] = []
    vi.spyOn(floor, 'nodeProblem').mockImplementation((version) => {
      asked.push(version)
      return 'Node.js 24.15 or later is needed, and this is Node.js 24.14.0.'
    })
    expect(checkStartup().fatal).toBe('Node.js 24.15 or later is needed, and this is Node.js 24.14.0.')
    expect(asked).toEqual([process.versions.node])
  })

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
