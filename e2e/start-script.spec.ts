/**
 * `npm start` with nothing configured. The standalone server changes its
 * working directory to the build folder; the start script must still keep
 * the data where the user ran the command, or the next build would delete
 * the vault.
 */
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { HOST, PASSPHRASE, PORT, REPO_ROOT, evidence, startApp, type AppServer } from './support/app'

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
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await page.getByLabel('Type it again').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Create vault' }).click()
  await expect(page.getByTestId('recovery-key')).toBeVisible()

  expect(readdirSync(app.dataDir)).toEqual(['remove-me.db'])
  expect(existsSync(insideBuild)).toBe(false)

  // The registry travels with the build: the brokers page works from the standalone folder.
  await page.goto('/brokers')
  await expect(page.getByRole('article')).toHaveCount(2)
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
