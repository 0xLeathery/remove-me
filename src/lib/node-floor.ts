/**
 * The oldest Node.js the app runs on. The server checks it first of all
 * when it starts (`scripts/standalone-server.cjs` for the production
 * server, `src/lib/startup.ts` for `next dev`) and refuses an older one
 * with a message that says which version is needed, instead of failing
 * later in a way that does not.
 *
 * 24.15 because the vault needs `node:sqlite` with defensive mode
 * (`src/lib/db/defensive.ts`). `package.json` states the same minimum in
 * `engines`, and CI runs the checks on exactly 24.15.0.
 *
 * No imports: the production server loads this file before anything else.
 */

export const MINIMUM_NODE = { major: 24, minor: 15 } as const

/**
 * @param version `process.versions.node`, for example `24.15.0`
 * @returns what is wrong, or `null` when this Node.js will do
 */
export function nodeProblem(version: string): string | null {
  const match = /^v?(\d+)\.(\d+)\./.exec(version)
  const found = match ? { major: Number(match[1]), minor: Number(match[2]) } : null
  const enough =
    found !== null &&
    (found.major > MINIMUM_NODE.major || (found.major === MINIMUM_NODE.major && found.minor >= MINIMUM_NODE.minor))
  if (enough) return null
  return (
    `Node.js ${MINIMUM_NODE.major}.${MINIMUM_NODE.minor} or later is needed, and this is Node.js ${version.replace(/^v/, '') || 'of an unknown version'}. ` +
    'Install a newer Node.js (https://nodejs.org), or use the Docker image, which carries its own.'
  )
}
