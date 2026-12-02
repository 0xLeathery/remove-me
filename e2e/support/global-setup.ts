import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  EVIDENCE_DIR,
  FIX_EVIDENCE_DIR,
  M3C_EVIDENCE_DIR,
  M3C_FIX_EVIDENCE_DIR,
  M3_EVIDENCE_DIR,
  M3_FIX_EVIDENCE_DIR,
  M4_EVIDENCE_DIR,
  REPO_ROOT,
} from './app'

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
  mkdirSync(M3_FIX_EVIDENCE_DIR, { recursive: true })
  mkdirSync(M3C_EVIDENCE_DIR, { recursive: true })
  mkdirSync(M3C_FIX_EVIDENCE_DIR, { recursive: true })
  mkdirSync(M4_EVIDENCE_DIR, { recursive: true })

  if (!existsSync(join(REPO_ROOT, '.next', 'standalone', 'server.js'))) {
    throw new Error('No production build found. Run `npm run e2e`, which builds first.')
  }
  // The build's entry point must be the project's own, with the guard in
  // front of the framework, and not the one `next build` generates: every
  // spec is then a check through the front.
  const entry = readFileSync(join(REPO_ROOT, '.next', 'standalone', 'server.js'), 'utf8')
  if (!entry.includes("require('./front/server/standalone.js')") || entry.includes('start-server')) {
    throw new Error('The build still has the server.js that `next build` generates. Run `npm run e2e`, which builds first.')
  }

  // The built registry must be the shipped one, file for file. The specs
  // never write to it: one that needs the made-up broker runs its server
  // from a stand-in folder outside the build (`startApp`).
  const shipped = readdirSync(join(REPO_ROOT, 'registry', 'brokers')).sort()
  const built = readdirSync(join(REPO_ROOT, '.next', 'standalone', 'registry', 'brokers')).sort()
  const extra = built.filter((name) => !shipped.includes(name))
  if (extra.length > 0 || built.length !== shipped.length) {
    throw new Error(
      `The built registry does not match registry/brokers (${extra.join(', ') || 'files are missing'}). Run \`npm run e2e\`, which builds first.`
    )
  }
  if (existsSync(join(REPO_ROOT, '.next', 'standalone', 'test-fixtures'))) {
    throw new Error('The build output holds test-fixtures/. It must not: see outputFileTracingExcludes in next.config.ts.')
  }
}
