import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { formatLongDate } from '@/lib/dates'
import type { RequestSummary } from '@/lib/db/repositories/requests'
import { isOverdue } from '@/lib/requests/due'
import { STATUS_LABELS, channelLabel, kindLabel } from '@/lib/requests/labels'

function DateCell({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">Not yet</span>
  return <time dateTime={value}>{formatLongDate(value)}</time>
}

/**
 * Requests with their state and dates. "Overdue" is worked out here, from
 * the due date and `today`, each time the page is rendered.
 */
export function RequestsTable({ requests, today }: { requests: RequestSummary[]; today: string }) {
  return (
    <div className="mt-6 overflow-x-auto rounded-xl border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50 text-muted-foreground text-xs tracking-wide uppercase">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Broker</th>
            <th scope="col" className="px-4 py-3 font-medium">Asks them to</th>
            <th scope="col" className="px-4 py-3 font-medium">Reference</th>
            <th scope="col" className="px-4 py-3 font-medium">State</th>
            <th scope="col" className="px-4 py-3 font-medium">Sent</th>
            <th scope="col" className="px-4 py-3 font-medium">Reply due</th>
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => (
            <tr key={request.id} data-testid="request-row" data-ref={request.refToken} className="border-t">
              <th scope="row" className="px-4 py-3 font-medium">
                <Link href={`/requests/${request.id}`} prefetch={false} className="underline underline-offset-4">
                  {request.brokerName}
                </Link>
              </th>
              <td data-testid="request-kind" className="px-4 py-3">
                {kindLabel(request.kind)}
                <span className="text-muted-foreground block text-xs">{channelLabel(request.channel)}</span>
              </td>
              <td className="px-4 py-3 font-mono">{request.refToken}</td>
              <td data-testid="request-state" className="px-4 py-3">
                {STATUS_LABELS[request.status]}
              </td>
              <td data-testid="request-sent" className="px-4 py-3">
                <DateCell value={request.sentAt} />
              </td>
              <td data-testid="request-due" className="px-4 py-3">
                <DateCell value={request.dueAt} />{' '}
                {isOverdue(request, today) && <Badge variant="destructive" className="text-white">Overdue</Badge>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
