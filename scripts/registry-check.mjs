/**
 * `npm run registry:check`: validates every file under registry/ the way the
 * app does when it starts, and lists every problem.
 *
 *   npm run registry:check                # ./registry
 *   npm run registry:check -- some/dir    # another registry folder
 *
 * Checked: each file against its schema, that a file is named after its
 * slug (or regime), that no slug belongs to two brokers, and that no domain belongs to two
 * brokers in the same jurisdiction.
 * Exit code 1 when anything is wrong.
 *
 * The checks themselves are the app's own (src/lib/registry/load.ts), read
 * here as TypeScript by Node itself. The hooks below give Node what the
 * bundler normally provides: the `@/` alias, file extensions, and the fact
 * that the app's source files are ES modules.
 */
import { registerHooks } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const EMPTY_MODULE = 'data:text/javascript,'

registerHooks({
  resolve(specifier, context, nextResolve) {
    // `server-only` exists to break a browser build. There is none here.
    if (specifier === 'server-only') return { url: EMPTY_MODULE, shortCircuit: true }

    const target = specifier.startsWith('@/')
      ? pathToFileURL(join(root, 'src', specifier.slice(2))).href
      : specifier
    try {
      return nextResolve(target, context)
    } catch (error) {
      const local = target.startsWith('.') || target.startsWith('file:')
      if (!local) throw error
      for (const suffix of ['.ts', '/index.ts']) {
        try {
          return nextResolve(target + suffix, context)
        } catch {}
      }
      throw error
    }
  },
  load(url, context, nextLoad) {
    return nextLoad(url, url.endsWith('.ts') ? { ...context, format: 'module-typescript' } : context)
  },
})

const { checkRegistry } = await import('../src/lib/registry/load.ts')

const dir = resolve(process.argv[2] ?? join(root, 'registry'))
const { problems, brokers, rules } = checkRegistry(dir)

if (problems.length > 0) {
  for (const { file, problem } of problems) console.error(`${file}\n  ${problem.replaceAll('\n', '\n  ')}\n`)
  console.error(`Registry check failed: ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'} in ${dir}`)
  process.exit(1)
}

console.log(`Registry OK: ${brokers} brokers, ${rules} rule ${rules === 1 ? 'pack' : 'packs'} in ${dir}`)
