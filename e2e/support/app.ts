/**
 * Starts and stops the built app for end-to-end tests.
 *
 *   const app = await startApp({ label: 'vault' })   // fresh temporary data directory
 *   ...
 *   await app.restart()                              // same data, new process: memory is gone
 *   await app.stop()                                 // also removes the temporary directory
 *
 * The server is the production build as shipped (the standalone server, the
 * same one `npm start` and the Docker image run) bound to 127.0.0.1 on a
 * spare port. It is started by the start script, so every request of every
 * spec passes the guard in front of the framework (`src/lib/security/front.ts`,
 * since M4) before it reaches the app. Only the fake persona below may be
 * typed into it.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, cpSync, createWriteStream, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const REPO_ROOT = resolve(__dirname, '..', '..')
export const EVIDENCE_DIR = join(REPO_ROOT, '.evidence', 'm2')
/** Evidence for the M2 fix round (findings I2 to I4). */
export const FIX_EVIDENCE_DIR = join(EVIDENCE_DIR, 'fix')
/** Evidence for milestone M3. The M1 and M2 specs keep writing to their own folder. */
export const M3_EVIDENCE_DIR = join(REPO_ROOT, '.evidence', 'm3')
/** Evidence for the M3 fix round (findings I1 to I5). */
export const M3_FIX_EVIDENCE_DIR = join(M3_EVIDENCE_DIR, 'fix')
/** Evidence for milestone M3c. Earlier milestones' specs keep writing to their own folders. */
export const M3C_EVIDENCE_DIR = join(REPO_ROOT, '.evidence', 'm3c')
/** Evidence for the M3c fix round (findings C1, I1 and I3). */
export const M3C_FIX_EVIDENCE_DIR = join(M3C_EVIDENCE_DIR, 'fix')
/** Evidence for milestone M4. Earlier milestones' specs keep writing to their own folders. */
export const M4_EVIDENCE_DIR = join(REPO_ROOT, '.evidence', 'm4')
export const PORT = Number(process.env.E2E_PORT ?? 3917)
export const HOST = '127.0.0.1'
export const BASE_URL = `http://${HOST}:${PORT}`

/** The only identity that may appear in tests. */
export const PERSONA = {
  firstName: 'Zebediah',
  lastName: 'Quartermaine',
  formerName: 'Zebediah Ashgrove',
  /** The contact mailbox. */
  email: 'zeb.quartermaine@example.test',
  oldEmail: 'zq.old@example.test',
  /** As typed, and as the app must store it. */
  mobile: '0491 570 156',
  mobileE164: '+61491570156',
  address: {
    line1: '12 Banksia Street',
    locality: 'Paddington',
    region: 'QLD',
    postcode: '4064',
  },
  state: 'Queensland',
  jurisdiction: 'AU-QLD',
} as const

/**
 * The second person of the household, for the tests of several people in
 * one vault (M3c Part B). Like `PERSONA`, made up: the mobile is in the
 * range reserved for fiction and the mailbox is under `.test`.
 */
export const SECOND_PERSONA = {
  firstName: 'Marigold',
  lastName: 'Quartermaine',
  email: 'marigold.q@example.test',
  mobile: '0491 570 157',
  mobileE164: '+61491570157',
  address: {
    line1: '7 Wattle Lane',
    locality: 'Newtown',
    region: 'NSW',
    postcode: '2042',
  },
  state: 'New South Wales',
  jurisdiction: 'AU-NSW',
} as const

export const PASSPHRASE = 'quokka harbour lantern 42'

/** The built server: what `npm start` and the Docker image run. */
const STANDALONE = join(REPO_ROOT, '.next', 'standalone')
const FIXTURE_BROKERS = join(REPO_ROOT, 'test-fixtures', 'registry', 'brokers')

/** How many entries of the shipped registry are verified, all of them for Australia. */
export const VERIFIED_BROKERS = 13

/**
 * Every email address a verified entry of the shipped registry carries: its
 * email channels, plus one address that a note mentions. Each was read from
 * the company's own site.
 */
export const VERIFIED_EMAILS = [
  'privacy@apollo.io',
  'support@contactout.com',
  'AU-Privacy@Cotality.com',
  'support@domain.com.au',
  'support@pricefinder.com.au',
  'customercomplaintsAU@equifax.com',
  'privacy@lusha.com',
  'privacy@quantium.com.au',
  'privacy@rocketreach.co',
  'ThryvPrivacy_au@thryv.com',
  'privacy@zoominfo.com',
]

/**
 * The made-up broker of `test-fixtures/registry/`: not a real company, with
 * names and addresses reserved for examples. One entry honours a correction,
 * offers email and post, has a postal address outside Australia and a web
 * form whose fields are not recorded, so one spec can cover all four without
 * depending on a real company's entry. It is served only by a server
 * started with `fixtureBrokers: true`.
 */
export const FIXTURE_BROKER = {
  slug: 'example-data-au',
  name: 'Example Data Co',
  legalName: 'Example Data Pty Ltd',
  email: 'privacy@example.test',
  formUrl: 'https://example.test/privacy/opt-out',
} as const

/**
 * The second made-up broker of `test-fixtures/registry/`: each kind of
 * request goes another way (`kinds` in its file). Stop marketing only
 * through its opt-out form, which has a note and recorded fields; access
 * by email or post and never through a form; correction by email or
 * through a form of its own. Served with `fixtureBrokers: true`, like
 * `FIXTURE_BROKER`.
 */
export const FIXTURE_FORMS = {
  slug: 'example-forms-au',
  name: 'Example Forms Co',
  legalName: 'Example Forms Pty Ltd',
  email: 'privacy@forms.example.test',
  optOutUrl: 'https://forms.example.test/opt-out',
  correctUrl: 'https://forms.example.test/correct-my-details',
  note: 'The form asks which right you are exercising. Choose the one about marketing.',
} as const

/**
 * A stand-in for the project folder whose registry also holds the made-up
 * brokers, in the system's temporary directory. Nothing is written into the
 * build itself, so a run that is killed leaves no test broker for a later
 * `npm start` to serve.
 *
 * It is laid out like the project, so that the start script itself runs
 * the server from it, as it does for `npm start`:
 *
 *   <root>/scripts/start.mjs            a copy of the project's start script
 *   <root>/.next/standalone/server.js   a copy of the built server's entry point
 *   <root>/.next/standalone/registry/   a copy of the built registry, plus the test brokers
 *   <root>/.next/standalone/<the rest>  links to everything else in the build
 *
 * The start script finds the build beside itself (`../.next/standalone`),
 * and the built server reads `registry/` in the folder its `server.js` is
 * in. Both are copies, not links: Node would follow a link back into the
 * project and find the real build. The entry point hands its own folder to
 * the server it loads (`front/`, a link like the rest), so the guard in
 * front of the framework runs here exactly as it does for `npm start`.
 *
 * @returns the stand-in folder, and the start script inside it
 */
function projectRootWithFixtureBrokers(): { root: string; startScript: string } {
  const root = mkdtempSync(join(tmpdir(), 'remove-me-e2e-server-'))
  const standalone = join(root, '.next', 'standalone')
  mkdirSync(standalone, { recursive: true })
  for (const name of readdirSync(STANDALONE)) {
    if (name === 'server.js' || name === 'registry') continue
    symlinkSync(join(STANDALONE, name), join(standalone, name))
  }
  copyFileSync(join(STANDALONE, 'server.js'), join(standalone, 'server.js'))
  cpSync(join(STANDALONE, 'registry'), join(standalone, 'registry'), { recursive: true })
  for (const name of readdirSync(FIXTURE_BROKERS)) {
    copyFileSync(join(FIXTURE_BROKERS, name), join(standalone, 'registry', 'brokers', name))
  }
  mkdirSync(join(root, 'scripts'))
  const startScript = join(root, 'scripts', 'start.mjs')
  copyFileSync(join(REPO_ROOT, 'scripts', 'start.mjs'), startScript)
  return { root, startScript }
}

export interface RawResponse {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

/** A request with full control of the headers, which a browser does not allow. */
export function rawRequest(
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string | Buffer
): Promise<RawResponse> {
  return new Promise((resolveRequest, reject) => {
    const req = request({ host: HOST, port: PORT, path, method, headers, timeout: 10_000 }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => (text += chunk))
      res.on('end', () => resolveRequest({ status: res.statusCode ?? 0, headers: res.headers, body: text }))
    })
    req.on('timeout', () => req.destroy(new Error('The request timed out')))
    req.on('error', reject)
    req.end(body)
  })
}

/** Path for a screenshot or log, for example `evidence('R1-setup.png')`. */
export function evidence(name: string): string {
  return join(EVIDENCE_DIR, name)
}

/** Path for a screenshot or log of milestone M3, for example `m3Evidence('A-R1-timeline.png')`. */
export function m3Evidence(name: string): string {
  return join(M3_EVIDENCE_DIR, name)
}

/** Path for a screenshot or log of the M3 fix round, for example `m3FixEvidence('I4-a.png')`. */
export function m3FixEvidence(name: string): string {
  return join(M3_FIX_EVIDENCE_DIR, name)
}

/** Path for a screenshot or log of milestone M3c, for example `m3cEvidence('A-R1a-second-tab-refused.png')`. */
export function m3cEvidence(name: string): string {
  return join(M3C_EVIDENCE_DIR, name)
}

/** Path for a screenshot or log of the M3c fix round, for example `m3cFixEvidence('C1a-after-switch.png')`. */
export function m3cFixEvidence(name: string): string {
  return join(M3C_FIX_EVIDENCE_DIR, name)
}

/** Path for a screenshot or log of milestone M4, for example `m4Evidence('A-R2-foreign-host-refused.log')`. */
export function m4Evidence(name: string): string {
  return join(M4_EVIDENCE_DIR, name)
}

/** Path for a screenshot or log of the M2 fix round, for example `fixEvidence('I4-a.png')`. */
export function fixEvidence(name: string): string {
  return join(FIX_EVIDENCE_DIR, name)
}

export interface AppServer {
  baseURL: string
  /** The data directory this server uses. */
  dataDir: string
  /** Path of the file collecting the server's output. */
  logPath: string
  /**
   * With `fixtureBrokers`: the brokers folder of the registry this server
   * reads, a copy in the stand-in folder. A test may change a file there
   * and `restart` the server to have it read the registry again; the
   * project's own registry and the build are never changed.
   */
  registryBrokersDir?: string
  /** The process ID of the server running now (it changes with `restart`). */
  pid(): number
  /** Stops the process and starts a new one on the same data directory. */
  restart(): Promise<void>
  /** Stops the process and deletes the data directory. */
  stop(): Promise<void>
}

export interface StartOptions {
  /** Names the server's log file in the evidence folder. */
  label: string
  /** The evidence folder the server's log goes to. Default: the M2 folder, where the earlier specs write. */
  evidenceDir?: string
  /** Extra environment variables, for example a short idle limit. */
  env?: Record<string, string>
  /**
   * Start the way `npm start` does for a user who configured nothing: no
   * `REMOVE_ME_DATA_DIR`, run from a (temporary) working directory. The
   * data directory is then `data` inside that directory.
   */
  unconfiguredDataDir?: boolean
  /**
   * Also serve the made-up brokers of `test-fixtures/registry/`
   * (`FIXTURE_BROKER`). The start script then runs the server from a
   * stand-in for the project folder in the temporary directory
   * (`projectRootWithFixtureBrokers`); the build folder itself is never
   * changed.
   */
  fixtureBrokers?: boolean
}

function probe(): Promise<number | null> {
  return new Promise((resolveProbe) => {
    const req = request({ host: HOST, port: PORT, path: '/setup', method: 'GET', timeout: 2000 }, (res) => {
      res.resume()
      resolveProbe(res.statusCode ?? null)
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolveProbe(null))
    req.end()
  })
}

export async function startApp(options: StartOptions): Promise<AppServer> {
  const base = mkdtempSync(join(tmpdir(), 'remove-me-e2e-'))
  const dataDir = options.unconfiguredDataDir ? join(base, 'data') : base
  const logPath = join(options.evidenceDir ?? EVIDENCE_DIR, `server-${options.label}.log`)
  // This server's own log starts empty; a restart then adds to it. Nothing
  // else in the evidence folder is touched.
  rmSync(logPath, { force: true })
  let child: ChildProcess | null = null
  const fixture = options.fixtureBrokers ? projectRootWithFixtureBrokers() : null

  async function start(): Promise<void> {
    if ((await probe()) !== null) {
      throw new Error(`Port ${PORT} is already in use. Stop whatever is listening there, or set E2E_PORT.`)
    }

    // Start from the caller's environment minus anything that changes the
    // app's behaviour, so a developer's shell cannot alter the results.
    const env: NodeJS.ProcessEnv = { ...process.env }
    for (const name of Object.keys(env)) {
      if (name.startsWith('REMOVE_ME_')) delete env[name]
    }

    const log = createWriteStream(logPath, { flags: 'a' })
    // Always the start script, as `npm start` runs it. With the test
    // brokers it is the copy in the stand-in folder, which finds the
    // stand-in build beside itself.
    const started = spawn(
      process.execPath,
      [fixture?.startScript ?? join(REPO_ROOT, 'scripts', 'start.mjs'), '--hostname', HOST, '--port', String(PORT)],
      {
        cwd: options.unconfiguredDataDir ? base : REPO_ROOT,
        env: {
          ...env,
          ...options.env,
          ...(options.unconfiguredDataDir ? {} : { REMOVE_ME_DATA_DIR: dataDir }),
          NODE_ENV: 'production',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    )
    started.stdout?.pipe(log, { end: false })
    started.stderr?.pipe(log, { end: false })
    started.once('exit', () => log.end())
    child = started

    const deadline = Date.now() + 30_000
    while (Date.now() < deadline) {
      if (started.exitCode !== null) {
        throw new Error(`The server exited early with code ${started.exitCode}. See ${logPath}`)
      }
      if ((await probe()) !== null) return
      await new Promise((r) => setTimeout(r, 150))
    }
    await halt()
    throw new Error(`The server did not answer within 30 seconds. See ${logPath}`)
  }

  async function halt(): Promise<void> {
    const running = child
    child = null
    if (!running || running.exitCode !== null) return
    await new Promise<void>((resolveExit) => {
      const force = setTimeout(() => running.kill('SIGKILL'), 5000)
      running.once('exit', () => {
        clearTimeout(force)
        resolveExit()
      })
      running.kill('SIGTERM')
    })
  }

  await start()

  return {
    baseURL: BASE_URL,
    dataDir,
    logPath,
    ...(fixture ? { registryBrokersDir: join(fixture.root, '.next', 'standalone', 'registry', 'brokers') } : {}),
    pid() {
      const running: ChildProcess | null = child
      if (!running?.pid) throw new Error('The server is not running')
      return running.pid
    },
    async restart() {
      await halt()
      await start()
    },
    async stop() {
      await halt()
      // Links are removed as links: the build they point into is untouched.
      if (fixture) rmSync(fixture.root, { recursive: true, force: true })
      rmSync(base, { recursive: true, force: true })
    },
  }
}
