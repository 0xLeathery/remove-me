/**
 * `npm start`: runs the production build on this machine.
 *
 *   npm start                      # http://127.0.0.1:3000
 *   npm start -- --port 3001
 *   npm start -- --hostname 0.0.0.0   # only with REMOVE_ME_ALLOWED_HOSTS, on a network you trust
 *
 * It runs `.next/standalone/server.js`, the same file the Docker image
 * runs. Since M4 that is this project's own server
 * (scripts/standalone-server.cjs, put there by `npm run build`): one
 * process in which every request passes a guard before Next.js sees it
 * (the Host and Origin checks, the cap on a body's size, the one form of
 * a path; src/lib/security/front.ts), and which refuses to start on a
 * Node.js older than 24.15.
 *
 * The server changes its working directory to .next/standalone, so two
 * defaults are pinned here first:
 * - it listens on 127.0.0.1 unless `--hostname` says otherwise, whatever
 *   the shell's HOSTNAME is;
 * - the data directory is ./data where the command is run (beside
 *   package.json for `npm start`), not inside the build folder, where the
 *   next build would delete it.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const server = join(root, '.next', 'standalone', 'server.js')

function option(name) {
  const args = process.argv.slice(2)
  const index = args.indexOf(`--${name}`)
  if (index !== -1 && args[index + 1]) return args[index + 1]
  const inline = args.find((arg) => arg.startsWith(`--${name}=`))
  return inline ? inline.slice(name.length + 3) : undefined
}

if (!existsSync(server) || !existsSync(join(root, '.next', 'standalone', '.next', 'static'))) {
  console.error('No production build found. Run `npm run build` first.')
  process.exit(1)
}

// A build that stopped half-way can leave Next.js's own server.js in place,
// which would start the app without the front guard. Start only the
// project's own server (scripts/standalone-server.cjs, put in place by
// scripts/prepare-standalone.mjs).
if (!readFileSync(server, 'utf8').includes("require('./front/server/standalone.js')")) {
  console.error('The production build is incomplete: its server is not this project\'s own. Run `npm run build` again.')
  process.exit(1)
}

// The shell's own HOSTNAME (the machine's name) must not decide where the server listens.
process.env.HOSTNAME = option('hostname') ?? '127.0.0.1'
process.env.PORT = option('port') ?? process.env.PORT ?? '3000'

// Resolved against the directory the command was run from, as in `npm run dev`.
const configured = process.env.REMOVE_ME_DATA_DIR?.trim()
process.env.REMOVE_ME_DATA_DIR = resolve(configured ? configured : 'data')

// The production server sends no telemetry today (Next.js only does that in
// `next dev` and `next build`, see scripts/next.mjs). Set anyway, so that a
// later Next.js version cannot start sending it from here.
process.env.NEXT_TELEMETRY_DISABLED = '1'

createRequire(import.meta.url)(server)
