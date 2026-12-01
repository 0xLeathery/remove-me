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

/** Builds the form a browser would post. */
export function form(fields: Record<string, string>): FormData {
  const data = new FormData()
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
