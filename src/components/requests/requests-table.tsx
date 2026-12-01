'use client'

import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { formatLongDate } from '@/lib/dates'
import type { RequestSummary } from '@/lib/db/repositories/requests'
import { isOverdue } from '@/lib/requests/due'
import { STATUS_LABELS, channelLabel, kindLabel } from '@/lib/requests/labels'
import { complaintOverdue } from '@/lib/requests/lifecycle'
import { useToday } from '@/lib/use-today'
import { OpenAsPerson, type RequestOwner } from './open-as-person'

/** A request on a list. On a list of several people's requests each has its `owner`. */
export type ListedRequest = RequestSummary & { owner?: RequestOwner }

function DateCell({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">Not yet</span>
  return <time dateTime={value}>{formatLongDate(value)}</time>
}

const overdueBadge = (
  <Badge variant="destructive" className="text-white">
    Overdue
  </Badge>
)

/**
 * Requests with their state and dates. "Overdue" is worked out here each
 * time the list is shown, from the due dates and the date of the person's
 * own device (the server's date until the page's scripts have taken over).
 *
 * A request whose complaint has been sent shows "Complaint sent ..., reply
 * due ..." under its own due date, and it is the complaint's due date that
 * can then be overdue.
 *
 * With `everyone`, the list holds several people's requests: each row
 * names whose it is (first name), and opening one switches to that person.
 */
export function RequestsTable({
  requests,
  serverToday,
  everyone = false,
}: {
  requests: ListedRequest[]
  serverToday: string
  everyone?: boolean
}) {
  const today = useToday(serverToday)

  return (
    <div className="mt-6 overflow-x-auto rounded-xl border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50 text-muted-foreground text-xs tracking-wide uppercase">
          <tr>
            {everyone && <th scope="col" className="px-4 py-3 font-medium">Person</th>}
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
              {everyone && (
                <td data-testid="request-person" className="px-4 py-3">
                  {request.owner?.firstName}
                </td>
              )}
              <th scope="row" className="px-4 py-3 font-medium">
                {everyone && request.owner ? (
                  <OpenAsPerson
                    owner={request.owner}
                    requestId={request.id}
                    label={`${request.brokerName}, ${request.refToken}, of ${request.owner.firstName}`}
                  >
                    {request.brokerName}
                  </OpenAsPerson>
                ) : (
                  <Link href={`/requests/${request.id}`} prefetch={false} className="underline underline-offset-4">
                    {request.brokerName}
                  </Link>
                )}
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
              <td className="px-4 py-3">
                <span data-testid="request-due">
                  <DateCell value={request.dueAt} />{' '}
                  {request.complaintSentAt === null && isOverdue(request, today) && overdueBadge}
                </span>
                {request.complaintSentAt !== null && request.complaintDueAt !== null && (
                  <span data-testid="request-complaint" className="mt-1 block text-xs">
                    Complaint sent {formatLongDate(request.complaintSentAt)}, reply due{' '}
                    {formatLongDate(request.complaintDueAt)} {complaintOverdue(request, today) && overdueBadge}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
