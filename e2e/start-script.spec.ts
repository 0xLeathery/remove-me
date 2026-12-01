/**
 * `npm start` with nothing configured. The standalone server changes its
 * working directory to the build folder; the start script must still keep
 * the data where the user ran the command, or the next build would delete
 * the vault.
 */
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { HOST, PORT, REPO_ROOT, VERIFIED_BROKERS, evidence, m4Evidence, startApp, type AppServer } from './support/app'
import { completeOnboarding, setUpVault } from './support/flows'

let app: AppServer

test.beforeAll(async () => {
  app = await startApp({ label: 'start-script', unconfiguredDataDir: true })
})

test.afterAll(async () => {
  await app?.stop()
})

test('with no REMOVE_ME_DATA_DIR the vault is created in ./data where the server was started', async ({ page }) => {
  const insideBuild = join(REPO_ROOT, '.next', 'standalone', 'data')
  expect(existsSync(app.dataDir)).toBe(false)
  expect(existsSync(insideBuild)).toBe(false)

  await page.goto('/')
  await expect(page).toHaveURL(/\/setup$/)
  await setUpVault(page)

  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])
  expect(existsSync(insideBuild)).toBe(false)

  // The registry travels with the build: the brokers page works from the standalone folder.
  await completeOnboarding(page)
  await page.goto('/brokers')
  await expect(page.getByRole('article')).toHaveCount(VERIFIED_BROKERS)
  await page.screenshot({ path: evidence('start-script-default-data-dir.png'), fullPage: true })
})

/** Runs the standalone server by hand, the way the start script is there to prevent. */
function runStandaloneByHand(env: Record<string, string>): Promise<{ code: number | null; output: string }> {
  return new Promise((resolveRun) => {
    const clean: NodeJS.ProcessEnv = { ...process.env }
    for (const name of Object.keys(clean)) {
      if (name.startsWith('REMOVE_ME_')) delete clean[name]
    }
    const child = spawn(process.execPath, [join(REPO_ROOT, '.next', 'standalone', 'server.js')], {
      cwd: REPO_ROOT,
      env: { ...clean, NODE_ENV: 'production', HOSTNAME: HOST, PORT: String(PORT + 1), ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    // A server that starts after all is stopped, and reported as still running.
    const giveUp = setTimeout(() => child.kill('SIGKILL'), 15_000)
    child.once('exit', (code) => {
      clearTimeout(giveUp)
      resolveRun({ code, output })
    })
  })
}

test('the standalone server run by hand refuses to start when the vault would sit inside the build folder', async () => {
  const insideBuild = join(REPO_ROOT, '.next', 'standalone', 'data')
  expect(existsSync(insideBuild)).toBe(false)

  // Nothing configured: the default ./data falls inside .next/standalone.
  const unconfigured = await runStandaloneByHand({})
  expect(unconfigured.code).toBe(1)
  expect(unconfigured.output).toContain('refusing to start')
  expect(unconfigured.output).toContain('REMOVE_ME_DATA_DIR')

  // Pointed there on purpose: refused as well.
  const configured = await runStandaloneByHand({ REMOVE_ME_DATA_DIR: join(insideBuild, 'vault') })
  expect(configured.code).toBe(1)
  expect(configured.output).toContain('refusing to start')

  expect(existsSync(insideBuild)).toBe(false)
  writeFileSync(
    evidence('A2-5-refuses-data-dir-inside-build.log'),
    [
      '$ node .next/standalone/server.js   (no REMOVE_ME_DATA_DIR)',
      `exit code ${unconfigured.code}`,
      unconfigured.output.trim(),
      '',
      '$ REMOVE_ME_DATA_DIR=.next/standalone/data/vault node .next/standalone/server.js',
      `exit code ${configured.code}`,
      configured.output.trim(),
      '',
    ].join('\n')
  )
})

test('M4: the build\'s server.js is the project\'s own; run by hand with nothing said about where to listen, it listens on 127.0.0.1 only, behind its guard', async () => {
  const standalone = join(REPO_ROOT, '.next', 'standalone')
  const entry = readFileSync(join(standalone, 'server.js'), 'utf8')
  // Nothing in the build starts Next.js by itself: its generated server.js is gone.
  expect(entry).toContain("require('./front/server/standalone.js')")
  expect(entry).toContain('nodeProblem(process.versions.node)')
  expect(entry).not.toContain('start-server')
  for (const file of ['lib/node-floor.js', 'lib/security/front.js', 'lib/security/guard.js', 'lib/security/request-guard.js', 'lib/security/headers.js', 'lib/security/limits.js', 'server/standalone.js', 'next-config.json']) {
    expect(existsSync(join(standalone, 'front', file)), file).toBe(true)
  }

  const dataDir = mkdtempSync(join(tmpdir(), 'remove-me-e2e-by-hand-'))
  const clean: NodeJS.ProcessEnv = { ...process.env }
  for (const name of Object.keys(clean)) {
    if (name.startsWith('REMOVE_ME_') || name === 'HOSTNAME') delete clean[name]
  }
  const port = PORT + 1
  const child = spawn(process.execPath, [join(standalone, 'server.js')], {
    cwd: REPO_ROOT,
    env: { ...clean, PORT: String(port), REMOVE_ME_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  try {
    await expect.poll(() => output, { timeout: 20_000 }).toContain(`remove-me: ready on http://127.0.0.1:${port} (listening on 127.0.0.1)`)
    const ask = async (path: string) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual' })
      await response.arrayBuffer()
      return response
    }
    expect((await ask('/healthz')).status).toBe(200)
    // `fetch` may not set a Host of its own choosing, so the foreign Host is sent by hand.
    const foreign = await new Promise<number>((resolveStatus, reject) => {
      const req = request({ host: '127.0.0.1', port, path: '/setup/', headers: { host: 'evil.example' } }, (res) => {
        res.resume()
        resolveStatus(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
    expect(foreign).toBe(403)
    expect((await ask('/setup/')).status).toBe(308)
  } finally {
    const exited = new Promise((resolveExit) => child.once('exit', resolveExit))
    child.kill('SIGTERM')
    const force = setTimeout(() => child.kill('SIGKILL'), 8000)
    await exited
    clearTimeout(force)
    rmSync(dataDir, { recursive: true, force: true })
  }
  // It stops when asked to, as a container needs it to (exit code 143 is "ended by SIGTERM").
  expect(child.exitCode).toBe(143)
  writeFileSync(
    m4Evidence('A-R3-standalone-server-by-hand.log'),
    [
      '$ PORT=3918 REMOVE_ME_DATA_DIR=<a temporary folder> node .next/standalone/server.js   (no HOSTNAME)',
      output.trim(),
      'GET /healthz: 200. GET /setup/ with Host evil.example: 403. GET /setup/: 308. SIGTERM: exit code 143.',
      '',
    ].join('\n')
  )
})
