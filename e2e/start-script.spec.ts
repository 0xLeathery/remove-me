/**
 * `npm start` with nothing configured. The standalone server changes its
 * working directory to the build folder; the start script must still keep
 * the data where the user ran the command, or the next build would delete
 * the vault.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PASSPHRASE, REPO_ROOT, evidence, startApp, type AppServer } from './support/app'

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
