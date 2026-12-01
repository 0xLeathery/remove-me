/**
 * M1 runtime checklist R15: idle auto-lock.
 * Uses its own server with the idle limit shortened to a few seconds.
 */
import { expect, test } from '@playwright/test'
import { PASSPHRASE, evidence, startApp, type AppServer } from './support/app'

const IDLE_SECONDS = 3

let app: AppServer

test.beforeAll(async () => {
  app = await startApp({
    label: 'idle-lock',
    env: { REMOVE_ME_IDLE_LOCK_SECONDS: String(IDLE_SECONDS) },
  })
})

test.afterAll(async () => {
  await app?.stop()
})

test('R15: a request after the idle limit is sent to /unlock', async ({ page }) => {
  await page.goto('/setup')
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await page.getByLabel('Type it again').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Create vault' }).click()
  await expect(page.getByTestId('recovery-key')).toBeVisible()

  // Within the limit the session works, and each request restarts the timer.
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.waitForTimeout((IDLE_SECONDS * 1000) / 2)
  await page.goto('/brokers')
  await expect(page).toHaveURL(/\/brokers$/)
  await page.waitForTimeout((IDLE_SECONDS * 1000) / 2 + 500)
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.screenshot({ path: evidence('R15a-active-session-stays-unlocked.png') })

  // No requests for longer than the limit.
  await page.waitForTimeout(IDLE_SECONDS * 1000 + 1500)
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/unlock$/)
  await expect(page.getByRole('heading', { name: 'Unlock' })).toBeVisible()
  await page.screenshot({ path: evidence('R15b-locked-after-idle-limit.png') })

  // The passphrase brings it back.
  await page.getByLabel('Passphrase').fill(PASSPHRASE)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
})
