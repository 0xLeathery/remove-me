'use client'

import Link from 'next/link'
import { OpenAsPerson } from '@/components/requests/open-as-person'
import { RequestsTable, type ListedRequest } from '@/components/requests/requests-table'
import { formatLongDate, isIsoDate } from '@/lib/dates'
import type { RequestSummary } from '@/lib/db/repositories/requests'
import { kindLabel } from '@/lib/requests/labels'
import {
  attentionList,
  complaintRefused,
  standingCounts,
  type AttentionReason,
} from '@/lib/requests/lifecycle'
import { useToday } from '@/lib/use-today'
import { RecheckActions } from '../requests/recheck-actions'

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
    case 'recheck': {
      const done = [...request.events].reverse().find((event) => event.type === 'completed')?.occurredAt
      return {
        why: `Check ${request.brokerName} again${done && isIsoDate(done) ? `: they said it was done on ${formatLongDate(done)}` : ''}`,
        action: 'See the request',
      }
    }
  }
}

/**
 * The dashboard's content: how many requests stand where, what needs the
 * person (most urgent first), and every request.
 *
 * What is overdue is worked out here, with the date of the person's own
 * device: a server in another time zone can be a day behind them. Nothing
 * here is personal data: brokers, kinds, states, dates and reference codes.
 *
 * With `everyone` it is the household's board: the requests of every
 * person in the vault, counted together, each row naming whose it is by
 * first name (the only personal detail here, given by the server-rendered
 * page of an unlocked session). Following a row switches to that person.
 */
export function DashboardBoard({
  requests,
  regulator,
  serverToday,
  everyone = false,
  recheckDays,
}: {
  requests: ListedRequest[]
  /**
   * What the regulator is called for short, from the rule pack: one name,
   * or, for "Everyone", the name for each person (by profile ID), because
   * two people may live under different laws.
   */
  regulator: string | Record<string, string>
  serverToday: string
  everyone?: boolean
  /**
   * How many days after a request is done the person is reminded to check
   * the broker again (the rule pack's own choice), for the sentence under
   * such reminders. Absent for "Everyone", where it may differ by person.
   */
  recheckDays?: number | null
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
              const regulatorName =
                typeof regulator === 'string' ? regulator : (regulator[request.owner?.profileId ?? ''] ?? 'regulator')
              const words = reasonWords(request, reason, regulatorName)
              const label = `${words.action}: ${request.brokerName}, ${request.refToken}`
              return (
                <li
                  key={request.id}
                  data-testid="attention-row"
                  data-ref={request.refToken}
                  data-reason={reason}
                  className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-lg border p-3 text-sm"
                >
                  {everyone && (
                    <span data-testid="attention-person" className="bg-muted rounded px-2 py-0.5 font-medium">
                      {request.owner?.firstName}
                    </span>
                  )}
                  <span className="font-medium">{request.brokerName}</span>
                  <span className="text-muted-foreground">{kindLabel(request.kind)}</span>
                  <span data-testid="attention-why">{words.why}</span>
                  {reason === 'recheck' && !everyone ? (
                    // Answered here, for the active person. On "Everyone" the row leads to the request, where the same two are.
                    <RecheckActions
                      id={request.id}
                      brokerName={request.brokerName}
                      refToken={request.refToken}
                      serverToday={serverToday}
                    />
                  ) : everyone && request.owner ? (
                    <OpenAsPerson
                      owner={request.owner}
                      requestId={request.id}
                      label={`${label}, of ${request.owner.firstName}`}
                      className="ml-auto"
                    >
                      {words.action}
                    </OpenAsPerson>
                  ) : (
                    <Link
                      href={`/requests/${request.id}`}
                      prefetch={false}
                      aria-label={label}
                      className="ml-auto underline underline-offset-4"
                    >
                      {words.action}
                    </Link>
                  )}
                </li>
              )
            })}
          </ol>
        )}
        {attention.some(({ reason }) => reason === 'recheck') && (
          <p data-testid="recheck-note" className="text-muted-foreground mt-3 max-w-3xl text-sm">
            “Check again” comes {recheckDays ? `${recheckDays} days` : 'some time'} after a broker said a
            request was done, because brokers keep collecting and your details can come back. That time
            is this app’s own choice, not a period set by law. A new request is only a draft until you
            send it; “Not needed” puts the reminder away for good.
          </p>
        )}
      </section>

      <section aria-labelledby="all-heading" className="mt-8">
        <h2 id="all-heading" className="text-lg font-semibold">
          All requests
        </h2>
        <RequestsTable requests={requests} serverToday={serverToday} everyone={everyone} />
      </section>
    </>
  )
}
