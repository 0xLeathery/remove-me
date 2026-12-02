/**
 * Runs after `next build`, on Next's standalone output (.next/standalone).
 * The Docker image is that folder and nothing else, so everything the
 * server needs must be in it when this script ends.
 *
 * 1. The browser assets, which the standalone output leaves out.
 * 2. The production server with the guard in front of the framework
 *    (src/server/standalone.ts and what it imports), compiled to plain
 *    JavaScript in `front/`. These are the app's own source files, the same
 *    ones the build bundled, not copies kept in step by hand.
 * 3. `server.js`: Next's generated one is replaced by
 *    scripts/standalone-server.cjs, after the configuration it carries has
 *    been saved to `front/next-config.json`. Nothing in the folder can then
 *    start Next.js without the front.
 *
 * Fails, and so fails the build, when any of this cannot be done: a build
 * with Next's own `server.js` still in place must never be mistaken for a
 * finished one.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const standalone = join(root, '.next', 'standalone')
const serverFile = join(standalone, 'server.js')
const front = join(standalone, 'front')
const configFile = join(front, 'next-config.json')
const source = join(root, 'src')

/** The production server's source. Everything it imports, directly or not, is compiled with it. */
const ENTRIES = [join(source, 'server', 'standalone.ts'), join(source, 'lib', 'node-floor.ts')]
/** The one package the production server may import. It is in the standalone folder's own node_modules. */
const PACKAGES = new Set(['next'])
/** What only this project's entry point does, by which a second run of this script knows its own work. */
const OURS = "require('./front/server/standalone.js')"

function fail(message) {
  console.error(`prepare-standalone: ${message}`)
  process.exit(1)
}

if (!existsSync(serverFile)) fail('no standalone build found in .next/standalone. Did `next build` succeed?')

// 1. Browser assets.
for (const [from, to] of [
  [join(root, '.next', 'static'), join(standalone, '.next', 'static')],
  [join(root, 'public'), join(standalone, 'public')],
]) {
  rmSync(to, { recursive: true, force: true })
  if (existsSync(from)) cpSync(from, to, { recursive: true })
}

// 3a. The configuration, out of the `server.js` that `next build` wrote. It
// is the object that file would have started Next.js with.
const generated = readFileSync(serverFile, 'utf8')
let config
if (generated.includes("require('next/dist/server/lib/start-server')")) {
  const match = /^const nextConfig = (\{.*\})\s*$/m.exec(generated)
  if (!match) fail('could not find the configuration in the server.js that `next build` generated. Has its format changed?')
  try {
    JSON.parse(match[1])
  } catch {
    fail('the configuration in the server.js that `next build` generated is not JSON. Has its format changed?')
  }
  config = match[1]
} else if (generated.includes(OURS) && existsSync(configFile)) {
  // Run a second time on the same build: keep what the first run saved.
  config = readFileSync(configFile, 'utf8')
} else {
  fail('.next/standalone/server.js is neither the one `next build` generates nor the one this script writes.')
}

// 2. The server and the front, compiled.
const require = createRequire(import.meta.url)
const ts = require('typescript')

function sourceFileFor(specifier, importer) {
  const base = resolve(dirname(importer), specifier)
  for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) {
    if (existsSync(candidate)) return candidate
  }
  return fail(`${relative(root, importer)} imports ${specifier}, which is not a TypeScript file of this project.`)
}

rmSync(front, { recursive: true, force: true })
const pending = [...ENTRIES]
const done = new Set()
while (pending.length > 0) {
  const file = pending.pop()
  if (done.has(file)) continue
  done.add(file)
  if (!file.startsWith(source + sep)) fail(`${relative(root, file)} is outside src/.`)

  const text = readFileSync(file, 'utf8')
  for (const { fileName: specifier } of ts.preProcessFile(text, true, true).importedFiles) {
    if (specifier.startsWith('node:') || PACKAGES.has(specifier)) continue
    if (!specifier.startsWith('.')) {
      fail(
        `${relative(root, file)} imports "${specifier}". The production server is compiled by itself: ` +
          'it may import Node\'s own modules (node:…), `next`, and files of this project by a relative path.'
      )
    }
    pending.push(sourceFileFor(specifier, file))
  }

  const output = ts.transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      newLine: ts.NewLineKind.LineFeed,
    },
  })
  const errors = (output.diagnostics ?? []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  if (errors.length > 0) {
    fail(`${relative(root, file)} did not compile: ${ts.flattenDiagnosticMessageText(errors[0].messageText, '\n')}`)
  }
  const target = join(front, relative(source, file).replace(/\.ts$/, '.js'))
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, output.outputText)
}

// The standalone folder's package.json has no "type"; say it here too, so
// that the compiled files stay CommonJS whatever that file comes to say.
writeFileSync(join(front, 'package.json'), '{"type": "commonjs"}\n')
writeFileSync(configFile, config)

// 3b. The entry point, in place of Next's.
const entry = readFileSync(join(root, 'scripts', 'standalone-server.cjs'), 'utf8')
if (!entry.includes(OURS)) fail('scripts/standalone-server.cjs no longer loads ./front/server/standalone.js.')
writeFileSync(serverFile, entry)

for (const needed of [join(front, 'server', 'standalone.js'), join(front, 'lib', 'node-floor.js'), join(front, 'lib', 'security', 'front.js')]) {
  if (!existsSync(needed)) fail(`${relative(root, needed)} was not written.`)
}
