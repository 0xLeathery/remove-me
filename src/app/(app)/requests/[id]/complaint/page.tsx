import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PersonPage } from '@/components/profile/person-mark'
import { formatLongDate, todayIso } from '@/lib/dates'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { getRequest } from '@/lib/db/repositories/requests'
import { brokerName, getBroker } from '@/lib/registry'
import { checkComplaintRecipient, complaintDetails, rulesFor, staleComplaintReply } from '@/lib/requests/complaint'
import { channelLabel, kindLabel } from '@/lib/requests/labels'
import { eventLabel } from '@/lib/requests/timeline'
import { versionOf } from '@/lib/requests/version'
import { complaintWordingSource, wordingChanged } from '@/lib/requests/wording'
import { requireProfile } from '@/lib/profile/guard'
import type { ProfileVault } from '@/lib/profile/scope'
import { LetterEditor } from '../letter-editor'
import { RecipientNotice } from '../recipient-notice'
import { SentLetter } from '../sent-letter'
import { orUnreadable } from '../unreadable-request'
import { ComplaintWordingNotice } from '../wording-notice'
import { DiscardComplaint } from './discard-complaint'
import { StaleComplaint } from './stale-complaint'

export const metadata = { title: 'Complaint | remove-me' }

/**
 * The written complaint to the organisation that is kept with a request:
 * a letter like the request's own, with the same tools. It exists only
 * once it has been prepared from the request's page; until then this
 * address is "not found".
 */
export default async function ComplaintPage({ params }: { params: Promise<{ id: string }> }) {
  // The active person's requests only: anyone else's is "not found" here.
  const { vault, mark } = await requireProfile()
  const { id } = await params
  // The complaint is kept in the request's sealed content: if that does not open, say so.
  return <PersonPage mark={mark}>{await orUnreadable(vault, id, () => complaintPage(vault, id))}</PersonPage>
}

async function complaintPage(vault: ProfileVault, id: string) {
  const request = await getRequest(vault, id)
  const complaint = request?.letter.complaint
  if (!request || !complaint) notFound()

  const rules = await rulesFor(vault, request)
  const name = brokerName(request.brokerSlug) ?? request.brokerSlug
  const sent = request.complaintSentAt !== null
  // Which published template the wording is based on. Not a check against the
  // legislation: a complaint has no legislative wording to check.
  const wordingSource = complaintWordingSource(complaint, rules)
  // What it discloses: while it is a draft, what the request disclosed; once
  // sent, what was still in its own text (kept with it since M3c).
  const written = await complaintDetails(vault, request)
  const details = (sent ? complaint.disclosed : undefined) ?? written?.details ?? null
  // A reply recorded since the complaint was written: it can no longer be
  // sent as it is (the server refuses it too).
  const overtakenBy = sent ? null : staleComplaintReply(complaint, await listRequestEvents(vault, request.id))
  // Like a draft request, a complaint not yet sent is checked against the registry as it is now.
  const recipient = checkComplaintRecipient(request, getBroker(request.brokerSlug))

  return (
    <section aria-labelledby="page-heading">
      <p className="text-sm">
        <Link
          href={`/requests/${request.id}`}
          prefetch={false}
          className="text-muted-foreground underline underline-offset-4"
        >
          Back to the request
        </Link>
      </p>
      <h1 id="page-heading" className="mt-2 text-2xl font-bold tracking-tight">
        Complaint to {name}
      </h1>
      <p className="text-muted-foreground mt-2 max-w-2xl text-sm">
        A written complaint to the organisation about how it handled your request. It is the step
        before a complaint to the regulator. This app does not send it: you do.
      </p>

      <dl className="mt-4 grid max-w-2xl grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">Reference</dt>
          <dd data-testid="request-ref" className="mt-1 font-mono">
            {request.refToken}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">About your request to</dt>
          <dd className="mt-1">
            {kindLabel(request.kind)}
            {request.sentAt ? `, sent ${formatLongDate(request.sentAt)}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">Goes by</dt>
          <dd data-testid="complaint-channel" className="mt-1">
            {channelLabel(complaint.channel)}
          </dd>
        </div>
        {request.complaintSentAt && request.complaintDueAt && (
          <div>
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">Complaint</dt>
            <dd data-testid="complaint-status" className="mt-1">
              Complaint sent {formatLongDate(request.complaintSentAt)}, reply due{' '}
              {formatLongDate(request.complaintDueAt)}
            </dd>
          </div>
        )}
      </dl>

      {details && (
        <div className="mt-6 max-w-2xl text-sm">
          <h2 className="text-muted-foreground text-xs tracking-wide uppercase">
            Details this complaint {sent ? 'disclosed' : 'discloses'}
          </h2>
          <dl data-testid="disclosed-details" className="mt-1 space-y-1">
            {details.map((detail, index) => (
              <div key={index} className="flex flex-wrap gap-x-2">
                <dt className="font-medium">{detail.label}:</dt>
                <dd className="break-all">{detail.value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-muted-foreground mt-1">
            {sent && complaint.disclosed
              ? 'The details the complaint carried when you recorded it as sent. A detail you took out of its text is not listed.'
              : request.letter.disclosed
                ? 'The details your request gave them when you sent it, and no others.'
                : 'Only your name and contact email: this request was sent before this app kept a copy of what each request disclosed.'}
          </p>
        </div>
      )}

      {complaint.recipient.email && (
        <div className="mt-6 text-sm">
          <p className="text-muted-foreground text-xs tracking-wide uppercase">Email it to</p>
          <p data-testid="recipient-email" className="mt-1 break-all">
            {complaint.recipient.email}
          </p>
        </div>
      )}
      {complaint.recipient.postalAddress && (
        <div className="mt-6 text-sm">
          <p className="text-muted-foreground text-xs tracking-wide uppercase">Post it to</p>
          <address data-testid="postal-address" className="mt-1 whitespace-pre-line not-italic">
            {complaint.recipient.postalAddress}
          </address>
        </div>
      )}

      {sent ? (
        <>
          <div className="mt-6">
            <ComplaintWordingNotice
              source={wordingSource}
              changed={wordingChanged(complaint.body, complaint.templateBody)}
            />
          </div>
          <SentLetter subject={complaint.subject} body={complaint.body} />
        </>
      ) : (
        <>
          {recipient.state !== 'current' && (
            <RecipientNotice
              what="complaint"
              id={request.id}
              brokerName={name}
              channel={complaint.channel}
              check={recipient}
            />
          )}
          {overtakenBy && (
            <StaleComplaint
              id={request.id}
              brokerName={name}
              basis={complaint.basis}
              reply={eventLabel(overtakenBy, { channel: request.channel })}
              repliedOn={formatLongDate(overtakenBy.occurredAt)}
            />
          )}
          {/* With no checked address there is no way to send it: only to discard it. */}
          {recipient.state !== 'unavailable' && (
            <LetterEditor
              // A new address is a new complaint to edit: start again from what is stored.
              key={`${complaint.recipient.email ?? ''}\n${complaint.recipient.postalAddress ?? ''}\n${complaint.templateBody}`}
              variant="complaint"
              // A complaint that a later reply has put out of date cannot be recorded as sent.
              sendable={!overtakenBy}
              id={request.id}
              version={versionOf(request)}
              refToken={request.refToken}
              recipientEmail={complaint.channel === 'email' ? complaint.recipient.email : undefined}
              subject={complaint.subject}
              body={complaint.body}
              templateBody={complaint.templateBody}
              wording={{ kind: 'complaint', source: wordingSource }}
              serverToday={todayIso()}
            />
          )}
          {!overtakenBy && <DiscardComplaint id={request.id} />}
        </>
      )}
    </section>
  )
}
