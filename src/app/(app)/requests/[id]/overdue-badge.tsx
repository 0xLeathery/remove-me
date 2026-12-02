'use client'

import { Badge } from '@/components/ui/badge'
import type { RequestStatus } from '@/lib/db/repositories/requests'
import { isOverdue } from '@/lib/requests/due'
import { useToday } from '@/lib/use-today'

/**
 * "Overdue", worked out with the date of the person's own device: a server
 * in another time zone can be a day behind them. Shown only while no
 * complaint has been sent; after that the complaint's own due date counts.
 */
export function OverdueBadge({
  status,
  dueAt,
  complaintSentAt,
  serverToday,
}: {
  status: RequestStatus
  dueAt: string | null
  complaintSentAt: string | null
  serverToday: string
}) {
  const today = useToday(serverToday)
  if (complaintSentAt !== null || !isOverdue({ status, dueAt }, today)) return null
  return (
    <Badge variant="destructive" className="text-white">
      Overdue
    </Badge>
  )
}
