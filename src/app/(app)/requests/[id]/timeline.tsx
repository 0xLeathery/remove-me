'use client'

import { formatLongDate, isIsoDate, todayIso } from '@/lib/dates'
import { useHydrated } from '@/lib/use-hydrated'

export interface TimelineEntry {
  id: string
  type: string
  /** A date the person gave (`YYYY-MM-DD`), or the moment the app recorded it (a timestamp). */
  occurredAt: string
  /** What happened, in plain words. */
  label: string
  note?: string
}

/**
 * The day of an event. A date the person gave is shown as given. A moment
 * the app recorded is shown as the day it was on the person's own device,
 * once the page's scripts have taken over; until then, as the day it was
 * in UTC, which is what the server's HTML holds.
 */
function EventDay({ occurredAt }: { occurredAt: string }) {
  const hydrated = useHydrated()
  // `isIsoDate` narrows its argument away in the branch below, so ask it about a copy.
  const given: unknown = occurredAt
  if (isIsoDate(given)) return <time dateTime={given}>{formatLongDate(given)}</time>

  const moment = new Date(occurredAt)
  if (Number.isNaN(moment.getTime())) return <span>{occurredAt}</span>
  const day = hydrated ? todayIso(moment) : occurredAt.slice(0, 10)
  return <time dateTime={occurredAt}>{isIsoDate(day) ? formatLongDate(day) : day}</time>
}

/** Everything recorded about a request, oldest first: the day, what happened, and the note if there is one. */
export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <ol data-testid="timeline" className="mt-2 max-w-2xl space-y-3 border-l pl-4 text-sm">
      {entries.map((entry) => (
        <li key={entry.id} data-testid="timeline-event" data-type={entry.type}>
          <p>
            <span className="text-muted-foreground">
              <EventDay occurredAt={entry.occurredAt} />
            </span>{' '}
            <span data-testid="timeline-label" className="font-medium">
              {entry.label}
            </span>
          </p>
          {entry.note && (
            <p data-testid="timeline-note" className="text-muted-foreground mt-1 break-words whitespace-pre-wrap">
              {entry.note}
            </p>
          )}
        </li>
      ))}
    </ol>
  )
}
