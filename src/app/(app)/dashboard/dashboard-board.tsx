'use client'

import Link from 'next/link'
import { RequestsTable } from '@/components/requests/requests-table'
import { formatLongDate } from '@/lib/dates'
import type { RequestSummary } from '@/lib/db/repositories/requests'
import { kindLabel } from '@/lib/requests/labels'
import {
  attentionList,
  complaintRefused,
  standingCounts,
  type AttentionReason,
} from '@/lib/requests/lifecycle'
import { useToday } from '@/lib/use-today'

/** Why a request is in the list, and what the person can do about it. */
function reasonWords(request: RequestSummary, reason: AttentionReason, regulator: string): { why: string; action: string } {
  switch (reason) {
    case 'asked':
      return { why: 'They asked you for something', action: 'See the request' }
    case 'complain':
      return {
        why:
          request.status === 'refused'
            ? 'They refused'
            : `Overdue: a reply was due ${request.dueAt ? formatLongDate(request.dueAt) : 'earlier'}`,
        action: 'Prepare a complaint',
      }
    case 'regulator':
      return {
        why: complaintRefused(request)
          ? 'They refused your complaint'
          : `Complaint overdue: a reply was due ${request.complaintDueAt ? formatLongDate(request.complaintDueAt) : 'earlier'}`,
        action: `Prepare your ${regulator} complaint`,
      }
    case 'draft':
      return { why: 'Draft, not yet sent', action: 'Open the draft' }
  }
}

/**
 * The dashboard's content: how many requests stand where, what needs the
 * person (most urgent first), and every request.
 *
 * What is overdue is worked out here, with the date of the person's own
 * device: a server in another time zone can be a day behind them. Nothing
 * here is personal data: brokers, kinds, states, dates and reference codes.
 */
export function DashboardBoard({
  requests,
  regulator,
  serverToday,
}: {
  requests: RequestSummary[]
  /** What the regulator is called for short, from the rule pack. */
  regulator: string
  serverToday: string
}) {
  const today = useToday(serverToday)
  const counts = standingCounts(requests, today)
  const attention = attentionList(requests, today)

  const count = (label: string, testId: string, value: number) => (
    <div className="rounded-xl border p-4">
      <dt className="text-muted-foreground text-xs tracking-wide uppercase">{label}</dt>
      <dd data-testid={testId} className="mt-1 text-2xl font-semibold">
        {value}
      </dd>
    </div>
  )

  return (
    <>
      <dl className="mt-6 grid max-w-3xl grid-cols-2 gap-4 sm:grid-cols-4">
        {count('Drafts', 'count-drafts', counts.drafts)}
        {count('Waiting for a reply', 'count-waiting', counts.waiting)}
        {count('Needs you', 'count-needs-you', counts.needsYou)}
        {count('Finished', 'count-finished', counts.finished)}
      </dl>

      <section aria-labelledby="attention-heading" className="mt-8">
        <h2 id="attention-heading" className="text-lg font-semibold">
          Needs your attention
        </h2>
        {attention.length === 0 ? (
          <p data-testid="attention-empty" className="text-muted-foreground mt-2 text-sm">
            Nothing needs your attention.
          </p>
        ) : (
          <ol data-testid="attention-list" className="mt-3 max-w-3xl space-y-2">
            {attention.map(({ request, reason }) => {
              const words = reasonWords(request, reason, regulator)
              return (
                <li
                  key={request.id}
                  data-testid="attention-row"
                  data-ref={request.refToken}
                  data-reason={reason}
                  className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-lg border p-3 text-sm"
                >
                  <span className="font-medium">{request.brokerName}</span>
                  <span className="text-muted-foreground">{kindLabel(request.kind)}</span>
                  <span data-testid="attention-why">{words.why}</span>
                  <Link
                    href={`/requests/${request.id}`}
                    prefetch={false}
                    aria-label={`${words.action}: ${request.brokerName}, ${request.refToken}`}
                    className="ml-auto underline underline-offset-4"
                  >
                    {words.action}
                  </Link>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby="all-heading" className="mt-8">
        <h2 id="all-heading" className="text-lg font-semibold">
          All requests
        </h2>
        <RequestsTable requests={requests} serverToday={serverToday} />
      </section>
    </>
  )
}
