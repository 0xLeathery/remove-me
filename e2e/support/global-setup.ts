import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE_DIR, REPO_ROOT, removeFixtureBrokers } from './app'

/** Starts every run with an empty evidence folder, and insists on a build. */
export default function globalSetup() {
  rmSync(EVIDENCE_DIR, { recursive: true, force: true })
  mkdirSync(EVIDENCE_DIR, { recursive: true })

  if (!existsSync(join(REPO_ROOT, '.next', 'standalone', 'server.js'))) {
    throw new Error('No production build found. Run `npm run e2e`, which builds first.')
  }

  // A run that was killed may have left a test broker in the built registry.
  removeFixtureBrokers()
}
