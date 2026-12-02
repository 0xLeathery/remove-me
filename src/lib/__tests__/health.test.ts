/**
 * The health check keeps its last result for 30 seconds, so that a page
 * (or a supervisor polling every second) cannot make the server write to
 * the data directory on every request. The other half of that bargain: a
 * kept "ok" must never outlive those 30 seconds.
 */
import { chmodSync, readdirSync, statSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HEALTH_REUSE_MS, forgetHealthStatus, healthStatus } from '../health'
import { useTestDataDir, type TestDataDir } from '@/test-support/next-mocks'

let data: TestDataDir

/** When the directory's list of files last changed: the probe file being made and removed moves it. */
function touched(): bigint {
  return statSync(data.dir, { bigint: true }).mtimeNs
}

beforeEach(() => {
  data = useTestDataDir('health')
  forgetHealthStatus()
})

afterEach(() => {
  chmodSync(data.dir, 0o700)
  forgetHealthStatus()
  data.cleanup()
})

describe('healthStatus', () => {
  it('reuses its last result for 30 seconds', () => {
    expect(HEALTH_REUSE_MS).toBe(30_000)
    expect(healthStatus(1000)).toEqual({ failed: [], fresh: true })
    expect(healthStatus(1001)).toEqual({ failed: [], fresh: false })
    expect(healthStatus(1000 + HEALTH_REUSE_MS - 1)).toEqual({ failed: [], fresh: false })
    expect(healthStatus(1000 + HEALTH_REUSE_MS)).toEqual({ failed: [], fresh: true })
  })

  it('writes to the data directory once for any number of calls inside that time', async () => {
    const before = touched()
    healthStatus(0)
    const afterFirst = touched()
    expect(afterFirst).toBeGreaterThan(before)

    for (let i = 1; i <= 50; i += 1) healthStatus(i)
    expect(touched()).toBe(afterFirst)
    expect(readdirSync(data.dir)).toEqual([])

    await new Promise((resolve) => setTimeout(resolve, 5))
    healthStatus(HEALTH_REUSE_MS)
    expect(touched()).toBeGreaterThan(afterFirst)
  })

  it.skipIf(process.getuid?.() === 0)(
    'does not let a kept "ok" hide a broken data directory for longer than the 30 seconds',
    () => {
      expect(healthStatus(0).failed).toEqual([])

      // The directory can no longer be written.
      chmodSync(data.dir, 0o500)
      expect(healthStatus(HEALTH_REUSE_MS - 1)).toEqual({ failed: [], fresh: false })
      expect(healthStatus(HEALTH_REUSE_MS)).toEqual({ failed: ['data_dir', 'sqlite'], fresh: true })
    }
  )

  it.skipIf(process.getuid?.() === 0)('keeps a failure for the same time, then looks again', () => {
    chmodSync(data.dir, 0o500)
    expect(healthStatus(0)).toEqual({ failed: ['data_dir', 'sqlite'], fresh: true })

    chmodSync(data.dir, 0o700)
    expect(healthStatus(HEALTH_REUSE_MS - 1)).toEqual({ failed: ['data_dir', 'sqlite'], fresh: false })
    expect(healthStatus(HEALTH_REUSE_MS)).toEqual({ failed: [], fresh: true })
  })

  it('checks again at once when the data directory is another one', () => {
    expect(healthStatus(0).fresh).toBe(true)
    const other = useTestDataDir('health-other')
    try {
      expect(healthStatus(1).fresh).toBe(true)
    } finally {
      other.cleanup()
      process.env.REMOVE_ME_DATA_DIR = data.dir
    }
  })

  it('checks again when the clock it is given runs backwards, instead of trusting an old result', () => {
    expect(healthStatus(50_000).fresh).toBe(true)
    expect(healthStatus(10_000).fresh).toBe(true)
  })

  it('hands out a copy: a caller cannot change what the next caller is told', () => {
    chmodSync(data.dir, 0o500)
    if (process.getuid?.() === 0) return
    const first = healthStatus(0)
    first.failed.length = 0
    expect(healthStatus(1).failed).toEqual(['data_dir', 'sqlite'])
  })
})
