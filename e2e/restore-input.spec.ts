/**
 * M4, A4 item 3: the restore file input sits inside the wait-for-scripts
 * group. While the page's scripts are still loading, the box takes no
 * file; before, a file chosen in that moment was not seen by the script
 * that sends it, and "Restore" stayed off with a file showing in the box.
 *
 * No vault is made and nothing but a made-up text file is chosen. Nothing
 * here contacts any other site.
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Route } from '@playwright/test'
import { M4_EVIDENCE_DIR, m4Evidence, startApp, type AppServer } from './support/app'

let app: AppServer
let scratch: string

test.beforeAll(async () => {
  app = await startApp({ label: 'restore-input', evidenceDir: M4_EVIDENCE_DIR })
  scratch = mkdtempSync(join(tmpdir(), 'remove-me-e2e-restore-input-'))
})

test.afterAll(async () => {
  await app?.stop()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
})

test('the backup file box takes no file until the page’s scripts have loaded, and a file chosen after that is seen', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/_next/static/**', async (route: Route) => {
    if (route.request().resourceType() === 'script') await held
    await route.continue()
  })

  await page.goto('/setup', { waitUntil: 'commit' })
  const group = page.getByRole('group', { name: 'Restore from a backup file' })
  const box = page.getByLabel('Backup file', { exact: true })
  const restore = page.getByRole('button', { name: 'Restore', exact: true })
  await expect(group).toHaveJSProperty('disabled', true)
  await expect(box).toBeDisabled()
  await expect(restore).toBeDisabled()
  await page.screenshot({ path: m4Evidence('A4-3a-restore-box-off-until-scripts-load.png'), fullPage: true })

  release()
  await page.unrouteAll({ behavior: 'wait' })
  await expect(group).toHaveJSProperty('disabled', false)
  await expect(box).toBeEnabled()
  // No file yet: nothing to restore.
  await expect(restore).toBeDisabled()

  // A file chosen now is seen: the button comes on, and the app answers about that file.
  const notABackup = join(scratch, 'notes.db')
  writeFileSync(notABackup, 'This is not a backup.\n')
  await box.setInputFiles(notABackup)
  await expect(restore).toBeEnabled()
  await restore.click()
  await expect(page.getByTestId('restore-error')).toContainText('not a backup of this app: it is not a database file')
  expect(readdirSync(app.dataDir)).toEqual([])
  await page.screenshot({ path: m4Evidence('A4-3b-file-chosen-after-scripts-is-seen.png'), fullPage: true })

  writeFileSync(
    m4Evidence('A4-3-restore-file-input.log'),
    [
      'With the scripts of /setup held back: the group "Restore from a backup file" is disabled, and with it the "Backup file" box and "Restore".',
      'Once they had loaded: the box took a file, "Restore" came on, and the app answered about that file ("... not a database file"). Nothing was written.',
      '',
    ].join('\n')
  )
})
