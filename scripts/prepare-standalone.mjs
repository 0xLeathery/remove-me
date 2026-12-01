/**
 * Runs after `next build`. Next's standalone output (.next/standalone) leaves
 * out the browser assets, so copy them in: the folder is then a complete,
 * self-contained server. The Dockerfile does the same two copies itself.
 */
import { cpSync, existsSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const standalone = join(root, '.next', 'standalone')

if (!existsSync(join(standalone, 'server.js'))) {
  console.error('No standalone build found in .next/standalone. Did `next build` succeed?')
  process.exit(1)
}

const copies = [
  [join(root, '.next', 'static'), join(standalone, '.next', 'static')],
  [join(root, 'public'), join(standalone, 'public')],
]

for (const [from, to] of copies) {
  rmSync(to, { recursive: true, force: true })
  if (existsSync(from)) cpSync(from, to, { recursive: true })
}
