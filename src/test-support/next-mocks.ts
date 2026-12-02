/**
 * Stand-ins for the parts of Next.js that server actions and route handlers
 * touch, so they can be called directly in unit tests:
 *
 *   vi.mock('next/headers', async () => (await import('@/test-support/next-mocks')).headersMock)
 *   vi.mock('next/navigation', async () => (await import('@/test-support/next-mocks')).navigationMock)
 *   vi.mock('next/cache', async () => (await import('@/test-support/next-mocks')).cacheMock)
 *
 * `jar` is the browser's cookie jar: clear it to be a caller with no
 * session. A redirect is thrown as `Error('REDIRECT:<url>')`.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PERSON_FIELD } from '@/lib/profile/mark'
import { sessionPerson } from '@/lib/vault/core'

export const jar = new Map<string, string>()

export const headersMock = {
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value)
    },
    delete: (name: string) => {
      jar.delete(name)
    },
  }),
}

export const navigationMock = {
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`)
  },
}

/** Paths passed to `revalidatePath`, in order. */
export const revalidated: string[] = []

export const cacheMock = {
  revalidatePath: (path: string) => {
    revalidated.push(path)
  },
}

/** The session cookie's name (`SESSION_COOKIE` in `@/lib/vault`, which cannot be imported from its own mock). */
const SESSION_COOKIE = 'rm_session'

/**
 * The person mark a page rendered just now would carry: the mark of the
 * session in `jar`, or an empty string when there is none.
 */
export function pageMark(): string {
  return sessionPerson(jar.get(SESSION_COOKIE))?.mark ?? ''
}

/**
 * Builds the form a browser would post from a page rendered just now: the
 * fields given, and the person mark every form of the app carries
 * (`PERSON_FIELD`), as the session has it at this moment.
 *
 * `person` says otherwise: a string is sent as the mark (a page rendered
 * before a switch), and `false` sends none.
 */
export function form(fields: Record<string, string>, options: { person?: string | false } = {}): FormData {
  const data = new FormData()
  const person = options.person ?? pageMark()
  if (person !== false && person.length > 0) data.set(PERSON_FIELD, person)
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

export interface TestDataDir {
  dir: string
  /** Removes the directory and restores the environment. Lock the vault and close the database first. */
  cleanup(): void
}

/** Points the app at a fresh temporary data directory and empties the cookie jar. */
export function useTestDataDir(label: string): TestDataDir {
  const saved = process.env.REMOVE_ME_DATA_DIR
  const dir = mkdtempSync(join(tmpdir(), `remove-me-${label}-`))
  process.env.REMOVE_ME_DATA_DIR = dir
  jar.clear()
  revalidated.length = 0
  return {
    dir,
    cleanup() {
      rmSync(dir, { recursive: true, force: true })
      if (saved === undefined) delete process.env.REMOVE_ME_DATA_DIR
      else process.env.REMOVE_ME_DATA_DIR = saved
    },
  }
}
