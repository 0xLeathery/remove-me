/**
 * Calendar dates as `YYYY-MM-DD` strings.
 *
 * Sent and due dates are days, not moments, so they are stored and compared
 * as plain date strings (which sort correctly as text). All arithmetic here
 * is done on the calendar, never through the local time zone.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function parts(value: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

function required(value: string) {
  const parsed = parts(value)
  if (!parsed) throw new Error('Not a date in the form YYYY-MM-DD')
  return parsed
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0')
}

/** Whether `value` is a real calendar date written as `YYYY-MM-DD`. */
export function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && parts(value) !== null
}

/** The calendar date, in this machine's time zone, of `now`. */
export function todayIso(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`
}

/** The date `days` calendar days after `date` (before it when negative). */
export function addDays(date: string, days: number): string {
  const { year, month, day } = required(date)
  const moved = new Date(Date.UTC(year, month - 1, day + days))
  return `${pad(moved.getUTCFullYear(), 4)}-${pad(moved.getUTCMonth() + 1, 2)}-${pad(moved.getUTCDate(), 2)}`
}

/** How many calendar days `to` is after `from` (negative when it is before). */
export function daysBetween(from: string, to: string): number {
  const start = required(from)
  const end = required(to)
  const day = 24 * 60 * 60 * 1000
  return Math.round(
    (Date.UTC(end.year, end.month - 1, end.day) - Date.UTC(start.year, start.month - 1, start.day)) / day
  )
}

/** The same day one year earlier (28 February for a 29 February). */
export function oneYearBefore(date: string): string {
  const { year, month, day } = required(date)
  const sameDay = `${pad(year - 1, 4)}-${pad(month, 2)}-${pad(day, 2)}`
  return isIsoDate(sameDay) ? sameDay : `${pad(year - 1, 4)}-02-28`
}

/** A date written for a letter, for example `1 December 2026`. */
export function formatLongDate(date: string): string {
  const { year, month, day } = required(date)
  return `${day} ${MONTHS[month - 1]} ${year}`
}

/**
 * "Today" as the person's own device has it, when a form sends it along.
 *
 * Letters and sent dates are dated by the person's calendar, not the
 * server's: a server in a container runs in UTC and is up to a day behind
 * someone in Australia. A device may therefore be one day ahead of or
 * behind the server, and no more.
 *
 * @returns the claimed date, or `null` when it is not a date or is more
 *   than one day from `serverToday`
 */
export function clientToday(claimed: unknown, serverToday: string): string | null {
  if (!isIsoDate(claimed)) return null
  if (claimed < addDays(serverToday, -1) || claimed > addDays(serverToday, 1)) return null
  return claimed
}
