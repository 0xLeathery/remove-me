'use client'

import { formatLongDate } from '@/lib/dates'
import { recheckDue } from '@/lib/requests/lifecycle'
import { useToday } from '@/lib/use-today'
import { RecheckActions } from '../recheck-actions'

/**
 * On the page of a request that is done: when the app will remind the
 * person to check that broker again, or, once that day has passed (by the
 * date of the person's own device), the reminder itself with its two
 * answers.
 *
 * Nothing is shown once the reminder has been answered ("Not needed", or a
 * new request prepared): the timeline says which.
 */
export function RecheckOffer({
  id,
  brokerName,
  refToken,
  recheckAt,
  recheckDays,
  serverToday,
}: {
  id: string
  brokerName: string
  refToken: string
  /** The day after which the reminder is due (`recheckDate`). */
  recheckAt: string
  /** The rule pack's number of days, for the sentence that says where the day comes from. */
  recheckDays: number
  serverToday: string
}) {
  const today = useToday(serverToday)
  const due = recheckDue({ status: 'completed', recheckAt }, today)
  const why = (
    <>
      Brokers keep collecting, so your details can come back after a request was done. The{' '}
      {recheckDays} days are this app’s own choice of when to look again, not a period set by law.
    </>
  )

  if (!due) {
    return (
      <p data-testid="recheck-later" className="text-muted-foreground mt-4 max-w-2xl text-sm">
        This app will remind you to check {brokerName} again after{' '}
        <time dateTime={recheckAt}>{formatLongDate(recheckAt)}</time>, {recheckDays} days after they said
        it was done. {why}
      </p>
    )
  }

  return (
    <div data-testid="recheck-offer" className="mt-4 max-w-2xl rounded-xl border p-6 text-sm">
      <h2 className="text-base font-semibold">Check {brokerName} again</h2>
      <p className="mt-2">
        More than {recheckDays} days have passed since they said this request was done. {why}
      </p>
      <p className="text-muted-foreground mt-2">
        A new request is a draft like any other, for the same broker, the same kind of request and
        the same way of sending it, with the details this one carried. Nothing is sent until you send
        it. “Not needed” puts this reminder away for good.
      </p>
      <div className="mt-4">
        <RecheckActions id={id} brokerName={brokerName} refToken={refToken} serverToday={serverToday} />
      </div>
    </div>
  )
}
