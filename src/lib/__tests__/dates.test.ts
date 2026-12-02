import { describe, expect, it } from 'vitest'
import { addDays, clientToday, daysBetween, formatLongDate, isIsoDate, oneYearBefore, todayIso } from '../dates'

describe('isIsoDate', () => {
  it('accepts a real calendar date in the form YYYY-MM-DD', () => {
    expect(isIsoDate('2026-12-01')).toBe(true)
    expect(isIsoDate('2028-02-29')).toBe(true)
  })

  it('rejects other shapes and dates that do not exist', () => {
    for (const value of ['', '2026-12-1', '01/12/2026', '2026-02-30', '2027-02-29', '2026-13-01', '2026-12-01T00:00:00Z']) {
      expect(isIsoDate(value), value).toBe(false)
    }
    expect(isIsoDate(undefined)).toBe(false)
    expect(isIsoDate(20261201)).toBe(false)
  })
})

describe('todayIso', () => {
  it('gives the local calendar date of the given moment', () => {
    expect(todayIso(new Date(2026, 11, 1, 0, 5))).toBe('2026-12-01')
    expect(todayIso(new Date(2026, 11, 1, 23, 55))).toBe('2026-12-01')
    expect(todayIso(new Date(2027, 0, 9, 12, 0))).toBe('2027-01-09')
  })
})

describe('daysBetween', () => {
  it('counts calendar days, across month ends, leap days and daylight saving', () => {
    expect(daysBetween('2026-10-31', '2026-12-01')).toBe(31)
    expect(daysBetween('2026-12-01', '2026-12-01')).toBe(0)
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2)
    // Clocks change in Australia in early October and early April.
    expect(daysBetween('2026-10-01', '2026-10-08')).toBe(7)
    expect(daysBetween('2026-12-01', '2026-11-30')).toBe(-1)
  })

  it('undoes addDays', () => {
    expect(daysBetween('2026-12-01', addDays('2026-12-01', 400))).toBe(400)
  })
})

describe('addDays', () => {
  it('adds calendar days across month and year ends', () => {
    expect(addDays('2026-12-01', 30)).toBe('2026-12-31')
    expect(addDays('2026-12-02', 30)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-12-01', 0)).toBe('2026-12-01')
  })

  it('subtracts with a negative count', () => {
    expect(addDays('2026-12-01', -31)).toBe('2026-10-31')
  })

  it('refuses a value that is not a date', () => {
    expect(() => addDays('yesterday', 1)).toThrow()
  })
})

describe('formatLongDate', () => {
  it('writes the date the way an Australian letter does', () => {
    expect(formatLongDate('2026-12-01')).toBe('1 December 2026')
    expect(formatLongDate('2027-01-31')).toBe('31 January 2027')
  })

  it('refuses a value that is not a date', () => {
    expect(() => formatLongDate('2026-12-01T10:00:00Z')).toThrow()
  })
})

describe('clientToday', () => {
  const SERVER = '2026-12-01'

  it("takes the person's own date when it is the server's or a day either side", () => {
    // A server in UTC is up to a day behind someone in Australia, and ahead of someone in Hawaii.
    for (const claimed of ['2026-11-30', '2026-12-01', '2026-12-02']) {
      expect(clientToday(claimed, SERVER), claimed).toBe(claimed)
    }
  })

  it('refuses a date more than a day from the server\'s', () => {
    for (const claimed of ['2026-11-29', '2026-12-03', '2025-12-01', '2027-12-01']) {
      expect(clientToday(claimed, SERVER), claimed).toBeNull()
    }
  })

  it('refuses anything that is not a date', () => {
    for (const claimed of ['', 'today', '01/12/2026', '2026-12-1', undefined, null, 20261201]) {
      expect(clientToday(claimed, SERVER), String(claimed)).toBeNull()
    }
  })

  it('works across a month and a year end', () => {
    expect(clientToday('2027-01-01', '2026-12-31')).toBe('2027-01-01')
    expect(clientToday('2026-12-31', '2027-01-01')).toBe('2026-12-31')
  })
})

describe('oneYearBefore', () => {
  it('gives the same day of the year before', () => {
    expect(oneYearBefore('2026-12-01')).toBe('2025-12-01')
    expect(oneYearBefore('2029-03-01')).toBe('2028-03-01')
    expect(oneYearBefore('2028-12-31')).toBe('2027-12-31')
  })

  it('gives 28 February for a 29 February', () => {
    expect(oneYearBefore('2028-02-29')).toBe('2027-02-28')
  })
})
