/**
 * Due dates. A request is overdue when it is still waiting for an answer
 * and its due date has passed. That is worked out each time a page is
 * rendered; nothing marks a request as overdue in the database.
 */
import { addDays } from '@/lib/dates'
import type { RequestStatus } from '@/lib/db/repositories/requests'

/** Statuses in which the broker still owes an answer. */
const WAITING: readonly RequestStatus[] = ['sent', 'acknowledged']

/** The date an answer is due: the sent date plus the response time in days. */
export function dueDate(sentAt: string, responseDays: number): string {
  return addDays(sentAt, responseDays)
}

/** Whether, on `today` (`YYYY-MM-DD`), the answer is late. */
export function isOverdue(
  request: { status: RequestStatus; dueAt: string | null },
  today: string
): boolean {
  if (!WAITING.includes(request.status)) return false
  if (request.dueAt === null) return false
  return today > request.dueAt
}
