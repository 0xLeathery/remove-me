/**
 * Runs the Next.js command line with its telemetry switched off.
 *
 *   node scripts/next.mjs dev --hostname 127.0.0.1
 *   node scripts/next.mjs build
 *   node scripts/next.mjs telemetry status     # prints "Status: Disabled"
 *
 * `next dev` and `next build` send anonymous usage data to Vercel unless
 * NEXT_TELEMETRY_DISABLED is set. This project makes no network calls, so
 * every npm script reaches Next.js through this file (checked by
 * src/lib/__tests__/next-telemetry.test.ts). Setting the variable here, and
 * not inline in package.json, also works on Windows.
 *
 * Running `npx next ...` directly skips this file: use the npm scripts.
 */
import { createRequire } from 'node:module'

process.env.NEXT_TELEMETRY_DISABLED = '1'

const require = createRequire(import.meta.url)
const nextBin = require.resolve('next/dist/bin/next')

// Next.js starts copies of itself from process.argv[1] (for example during
// `next build`); they inherit the variable set above.
process.argv[1] = nextBin
require(nextBin)
