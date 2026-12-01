'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { formatLongDate } from '@/lib/dates'
import { complaintRefused, regulatorReady, type Trackable } from '@/lib/requests/lifecycle'
import { useToday } from '@/lib/use-today'

/**
 * The step after the complaint to the organisation, on the request's own
 * page: the offer to prepare the complaint for the regulator, or, once
 * lodged, the way back to what was prepared.
 *
 * Offered when the complaint was sent and its due date has passed (by the
 * date of the person's own device), or the organisation refused it. Not
 * before; the page it links to answers "not found" before then.
 */
export function RegulatorOffer({
  id,
  brokerName,
  standing,
  regulator,
  regulatorName,
  serverToday,
}: {
  id: string
  brokerName: string
  standing: Trackable
  /** What the regulator is called for short, and in full. */
  regulator: string
  regulatorName: string
  serverToday: string
}) {
  const today = useToday(serverToday)
  const lodged = standing.events.find((event) => event.type === 'escalated')

  if (lodged) {
    return (
      <div className="mt-4 max-w-2xl text-sm">
        <p data-testid="regulator-status">
          You lodged a complaint with the {regulator} on{' '}
          <time dateTime={lodged.occurredAt}>{formatLongDate(lodged.occurredAt)}</time>.
        </p>
        <p className="mt-1">
          <Link href={`/requests/${id}/regulator`} prefetch={false} className="underline underline-offset-4">
            Read what you prepared for it
          </Link>
        </p>
      </div>
    )
  }

  if (!regulatorReady(standing, today)) return null

  return (
    <div data-testid="regulator-offer" className="mt-4 max-w-2xl rounded-xl border p-6 text-sm">
      <p>
        {complaintRefused(standing)
          ? `${brokerName} answered your complaint without resolving it.`
          : `${brokerName} has not answered your complaint in time.`}{' '}
        The next step is a complaint to the regulator, the {regulatorName}. This app lays out what its
        form asks for; you lodge it yourself.
      </p>
      <Button asChild className="mt-4">
        <Link href={`/requests/${id}/regulator`} prefetch={false}>
          Prepare your {regulator} complaint
        </Link>
      </Button>
    </div>
  )
}
