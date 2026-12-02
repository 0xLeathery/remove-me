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

/**
 * A second made-up broker, `test-fixtures/registry/brokers/example-forms-au.yaml`:
 * each kind of request goes another way (`kinds`). Stop marketing only
 * through its opt-out form, which has a note (`form_note`) and fields for
 * a middle name, the country and the address in parts; access by email or
 * post and never through a form; correction by email or a form of its own.
 */
export const FIXTURE_FORMS = {
  slug: 'example-forms-au',
  name: 'Example Forms Co',
  legalName: 'Example Forms Pty Ltd',
  email: 'privacy@forms.example.test',
  postalAddress: 'Example Forms Pty Ltd\nPO Box 99\nSydney NSW 2000',
  optOutUrl: 'https://forms.example.test/opt-out',
  correctUrl: 'https://forms.example.test/correct-my-details',
  note: 'The form asks which right you are exercising. Choose the one about marketing.',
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
