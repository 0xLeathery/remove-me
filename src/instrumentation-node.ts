/**
 * Startup checks for the Node.js server (imported once by
 * `instrumentation.ts`):
 *
 * - Refuses to start when the vault would be created inside the build
 *   folder (see `dataDirProblem`).
 * - Warns about `REMOVE_ME_ALLOWED_HOSTS` entries that can never match.
 *
 * Only configuration is printed here, never anything from the vault.
 */
import { checkStartup } from '@/lib/startup'

const { fatal, warnings } = checkStartup()

for (const warning of warnings) console.warn(`remove-me: ${warning}`)
if (fatal) {
  console.error(`remove-me: refusing to start. ${fatal}`)
  process.exit(1)
}
