/**
 * Due dates. A request is overdue when it is still waiting for the broker
 * (sent, acknowledged, or the broker asked for something) and its due date
 * has passed. That is worked out each time a page is rendered; nothing
 * marks a request as overdue in the database.
 *
 * No server-only imports: lists work this out in the browser, with the
 * date of the person's own device.
 */
import { addDays } from '@/lib/dates'
import type { RequestStatus } from '@/lib/db/repositories/requests'

/** Statuses in which the broker still owes an answer. */
const WAITING: readonly RequestStatus[] = ['sent', 'acknowledged', 'action_required']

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
