import { defineConfig, devices } from '@playwright/test'
import { BASE_URL } from './e2e/support/app'

/**
 * End-to-end tests. Run with `npm run e2e`, which builds first.
 *
 * Each spec file starts its own production server on a spare port with a
 * temporary data directory (see `e2e/support/app.ts`), so the files run one
 * at a time. Screenshots and logs are written to `.evidence/m2/` by the M1
 * and M2 specs, and to `.evidence/m3/`, `.evidence/m3c/` and `.evidence/m4/` by
 * the specs of those milestones.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/support/global-setup.ts',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    // Traces and videos would record whatever is typed; evidence is the
    // explicit screenshots only.
    trace: 'off',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
