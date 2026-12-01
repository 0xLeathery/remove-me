'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonField } from '@/components/profile/person-mark'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { noteTyping } from '@/components/vault/activity'
import { useUnsavedWarning } from '@/components/vault/unsaved-warning'
import { formatLongDate } from '@/lib/dates'
import { complaintOffered, complaintOverdue, type Trackable } from '@/lib/requests/lifecycle'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { prepareComplaintAction, type LetterState } from '../actions'

const initialState: LetterState = {}

interface ComplaintOfferProps {
  id: string
  brokerName: string
  /** Where the request stands: its state, its dates and the kinds of its events. */
  standing: Trackable
  /** A complaint has been prepared and not yet recorded as sent. */
  hasDraft: boolean
  /** A reply has been recorded since that complaint was written, so what it says about their response is out of date. */
  draftStale: boolean
  /** The organisation has responded, so the complaint needs the person's own reason. */
  needsReason: boolean
  /** Whether there is a checked email or postal address a written complaint can go to. */
  hasAddress: boolean
  /** The request went through the broker's web form, so a complaint needs another address from the entry. */
  viaForm: boolean
  /**
   * The letter that was sent did not carry both the person's name and
   * their contact email (they took one out by hand). The complaint needs
   * both and the app does not put back what was taken out, so it writes none.
   */
  detailsRemoved: boolean
  /** The page the entry's contact details were read from: the company's privacy policy. */
  policyUrl: string | null
  /** The regulator, as the rule pack names it, and the days the organisation is given to answer. */
  regulator: string
  responseDays: number
  reasonMaxLength: number
  serverToday: string
}

/**
 * The complaint to the organisation, on the request's own page: where it
 * stands once sent, the way back to a draft, or the offer to prepare one.
 *
 * It is offered for a request that is overdue or was refused and has no
 * complaint yet, and not otherwise. "Overdue" is worked out with the date
 * of the person's own device; the server decides again, with the same
 * date, when the form arrives.
 */
export function ComplaintOffer({
  id,
  brokerName,
  standing,
  hasDraft,
  draftStale,
  needsReason,
  hasAddress,
  viaForm,
  detailsRemoved,
  policyUrl,
  regulator,
  responseDays,
  reasonMaxLength,
  serverToday,
}: ComplaintOfferProps) {
  const [state, formAction, pending] = useActionState(prepareComplaintAction, initialState)
  const today = useToday(serverToday)
  const [reason, setReason] = useState('')
  const hydrated = useHydrated()
  useUnsavedWarning(reason.trim().length > 0 && !pending)

  const link = 'underline underline-offset-4'

  if (standing.complaintSentAt !== null && standing.complaintDueAt !== null) {
    return (
      <div className="mt-4 max-w-2xl text-sm">
        <p data-testid="complaint-status">
          Complaint sent <time dateTime={standing.complaintSentAt}>{formatLongDate(standing.complaintSentAt)}</time>,
          reply due <time dateTime={standing.complaintDueAt}>{formatLongDate(standing.complaintDueAt)}</time>{' '}
          {complaintOverdue(standing, today) && (
            <Badge variant="destructive" className="text-white">
              Overdue
            </Badge>
          )}
        </p>
        <p className="mt-1">
          <Link href={`/requests/${id}/complaint`} prefetch={false} className={link}>
            Read the complaint you sent
          </Link>
        </p>
      </div>
    )
  }

  if (hasDraft) {
    return (
      <div className="mt-4 max-w-2xl text-sm">
        <p data-testid="complaint-draft">
          You have prepared a complaint to {brokerName} and have not recorded it as sent.
        </p>
        {draftStale && (
          <p role="note" data-testid="complaint-draft-stale" className="mt-1">
            <strong>A reply was recorded after it was written.</strong> What it says about their
            response is out of date, so it can no longer be recorded as sent. Open it to discard it
            and prepare a new one.
          </p>
        )}
        <p className="mt-1">
          <Link href={`/requests/${id}/complaint`} prefetch={false} className={link}>
            Open the complaint
          </Link>
        </p>
      </div>
    )
  }

  if (!complaintOffered(standing, today)) return null

  if (detailsRemoved) {
    return (
      <p role="note" data-testid="complaint-details-removed" className="mt-4 max-w-2xl rounded-lg border p-4 text-sm">
        <strong>This app cannot write the complaint to {brokerName} for you.</strong> The letter you sent
        did not carry both your name and your contact email. The complaint this app writes is signed
        with your name and asks for the answer at your contact email, and the app does not put back a
        detail you took out of your letter. You can still complain to {brokerName} in your own words.
      </p>
    )
  }

  if (!hasAddress) {
    return (
      <p role="note" data-testid="complaint-no-address" className="mt-4 max-w-2xl rounded-lg border p-4 text-sm">
        <strong>There is no {viaForm ? '' : 'checked '}address for a written complaint to {brokerName}.</strong>{' '}
        {viaForm
          ? 'Its entry in the registry gives only its web form, and a complaint is a letter.'
          : 'The registry no longer gives the address this request went to: the company has left the registry, its entry is no longer verified, or it no longer takes requests that way.'}{' '}
        Look for an email or postal address for complaints in the company’s privacy policy
        {policyUrl ? (
          <>
            :{' '}
            <a href={policyUrl} target="_blank" rel="noreferrer noopener" className={`${link} break-all`}>
              {policyUrl}
            </a>{' '}
            <span className="text-muted-foreground">(opens the company’s site in a new tab)</span>
          </>
        ) : (
          '.'
        )}
      </p>
    )
  }

  return (
    <form action={formAction} method="post" className="mt-4 max-w-2xl rounded-xl border p-6">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="today" value={today} />
      {/* Off until the page's scripts have loaded: the reason's box is filled in by script. */}
      <ScriptFields label={`Prepare a complaint to ${brokerName}`}>
        <p className="text-sm">
          {standing.status === 'refused'
            ? `${brokerName} refused this request.`
            : `${brokerName} has not resolved this request in time.`}{' '}
          The next step is a written complaint to {brokerName} itself: the regulator ({regulator}) expects
          you to complain to the organisation first and to give it {responseDays} days to answer. This app
          writes the complaint for you to read, change and send yourself.
        </p>

        {needsReason && (
          <div className="mt-4 space-y-2">
            <Label htmlFor="complaintReason">Why their response does not resolve your request</Label>
            <textarea
              id="complaintReason"
              name="reason"
              rows={4}
              maxLength={reasonMaxLength}
              className="border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value)
                noteTyping()
              }}
            />
            <p className="text-muted-foreground text-xs">
              It goes into the complaint as you write it, after “your response does not resolve my
              request:”. Up to {reasonMaxLength.toLocaleString('en-AU')} characters.
            </p>
          </div>
        )}

        <Button type="submit" className="mt-4" disabled={pending || !hydrated}>
          {pending ? 'Preparing…' : `Prepare a complaint to ${brokerName}`}
        </Button>
        <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
          {!pending ? state.error : ''}
        </p>
        <PersonField answers={[pending ? null : state]} />
      </ScriptFields>
    </form>
  )
}
