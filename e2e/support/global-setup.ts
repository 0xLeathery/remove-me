import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { EVIDENCE_DIR, FIX_EVIDENCE_DIR, M3_EVIDENCE_DIR, REPO_ROOT, removeFixtureBrokers } from './app'

/**
 * Makes sure the evidence folders exist, and insists on a build.
 *
 * Nothing in the evidence folder is deleted here. A run of one spec file
 * writes only that file's screenshots and logs, each over its own earlier
 * copy; what other specs, or people, left there stays.
 */
export default function globalSetup() {
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  mkdirSync(FIX_EVIDENCE_DIR, { recursive: true })
  mkdirSync(M3_EVIDENCE_DIR, { recursive: true })

  if (!existsSync(join(REPO_ROOT, '.next', 'standalone', 'server.js'))) {
    throw new Error('No production build found. Run `npm run e2e`, which builds first.')
  }

  // A run that was killed may have left a test broker in the built registry.
  removeFixtureBrokers()
}
