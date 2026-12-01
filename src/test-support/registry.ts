/**
 * A registry for tests that need one broker with everything at once: it
 * honours a correction request, offers email, post and a web form, has a
 * postal address outside Australia, and its form has no recorded fields.
 * Shipped entries have some of these each; tests that pin wording or
 * behaviour use the made-up broker so they do not change when a real
 * company's entry does.
 *
 * `useFixtureRegistry()` puts the shipped registry plus the made-up broker
 * of `test-fixtures/registry/` in the place where the app keeps the
 * registry it has read (see `src/lib/registry/index.ts`). Nothing about
 * the fixture is real, and it is never part of `registry/`.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRegistry } from '@/lib/registry/load'

export const FIXTURE_BROKER = {
  slug: 'example-data-au',
  name: 'Example Data Co',
  legalName: 'Example Data Pty Ltd',
  email: 'privacy@example.test',
  postalAddress: 'Example Data Pty Ltd\n1 Example Road\nLondon EC1A 1AA\nUnited Kingdom',
  formUrl: 'https://example.test/privacy/opt-out',
} as const

const SLOT = Symbol.for('remove-me.registry')

export interface FixtureRegistry {
  /** Puts back whatever registry was in memory before. */
  cleanup(): void
}

export function useFixtureRegistry(): FixtureRegistry {
  const dir = mkdtempSync(join(tmpdir(), 'remove-me-fixture-registry-'))
  cpSync(join(process.cwd(), 'registry'), dir, { recursive: true })
  cpSync(join(process.cwd(), 'test-fixtures', 'registry'), dir, { recursive: true })

  const store = globalThis as Record<symbol, unknown>
  const previous = store[SLOT]
  store[SLOT] = { registry: loadRegistry(dir), synced: new WeakSet() }
  rmSync(dir, { recursive: true, force: true })

  return {
    cleanup() {
      store[SLOT] = previous
    },
  }
}
