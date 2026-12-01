import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { formatLongDate, todayIso } from '@/lib/dates'
import { getRequest } from '@/lib/db/repositories/requests'
import { brokerName, getRulePack } from '@/lib/registry'
import { disclosedDetails } from '@/lib/requests/disclosed'
import { isOverdue } from '@/lib/requests/due'
import { STATUS_LABELS, channelLabel, kindLabel } from '@/lib/requests/labels'
import { getTemplate } from '@/lib/requests/templates'
import { requireUnlocked } from '@/lib/vault'
import { DiscardDraft } from './discard-draft'
import { LetterEditor } from './letter-editor'
import { SentLetter } from './sent-letter'

export const metadata = { title: 'Request | remove-me' }

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const vault = await requireUnlocked()
  const { id } = await params

  const request = await getRequest(vault, id)
  if (!request) notFound()

  const template = getTemplate(request.templateId)
  const rules = getRulePack('AU')
  const today = todayIso()
  const wordingVerified = (template?.wordingVerified ?? false) && (rules?.wording_verified ?? false)
  const overdue = isOverdue(request, today)
  const disclosed = await disclosedDetails(vault, request)

  return (
    <section aria-labelledby="page-heading">
      <p className="text-sm">
        <Link href="/requests" prefetch={false} className="text-muted-foreground underline underline-offset-4">
          All requests
        </Link>
      </p>
      <h1 id="page-heading" className="mt-2 text-2xl font-bold tracking-tight">
        Request to {brokerName(request.brokerSlug) ?? request.brokerSlug}
      </h1>

      <dl className="mt-4 grid max-w-2xl grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">Reference</dt>
          <dd data-testid="request-ref" className="mt-1 font-mono">
            {request.refToken}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">State</dt>
          <dd data-testid="request-status" className="mt-1">
            {STATUS_LABELS[request.status]}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">Asks them to</dt>
          <dd className="mt-1">
            {kindLabel(request.kind)} ({request.legalBasis})
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">Goes by</dt>
          <dd className="mt-1">{channelLabel(request.channel)}</dd>
        </div>
        {request.sentAt && (
          <div>
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">Sent</dt>
            <dd className="mt-1">
              <time dateTime={request.sentAt}>{formatLongDate(request.sentAt)}</time>
            </dd>
          </div>
        )}
        {request.dueAt && (
          <div>
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">Reply due</dt>
            <dd className="mt-1">
              <time dateTime={request.dueAt}>{formatLongDate(request.dueAt)}</time>{' '}
              {overdue && <Badge variant="destructive" className="text-white">Overdue</Badge>}
            </dd>
          </div>
        )}
      </dl>

      <div className="mt-6 max-w-2xl text-sm">
        <h2 className="text-muted-foreground text-xs tracking-wide uppercase">Details this request discloses</h2>
        <dl data-testid="disclosed-details" className="mt-1 space-y-1">
          {disclosed.list.map((detail, index) => (
            <div key={index} className="flex flex-wrap gap-x-2">
              <dt className="font-medium">{detail.label}:</dt>
              <dd className="break-all">{detail.value}</dd>
            </div>
          ))}
        </dl>
        {disclosed.missing > 0 && (
          <p className="text-muted-foreground mt-1">
            {disclosed.missing === 1 ? 'One detail' : `${disclosed.missing} details`} chosen for this request{' '}
            {disclosed.missing === 1 ? 'has' : 'have'} since been taken off your profile.
          </p>
        )}
        <p className="text-muted-foreground mt-1">
          Chosen when the request was prepared, shown as your profile has them now. The broker sees
          only what is in the {request.channel === 'web_form' ? 'form you submit' : 'letter you send'}.
        </p>
      </div>

      {wordingVerified ? (
        <p role="note" data-testid="wording-notice" className="text-muted-foreground mt-6 max-w-2xl rounded-lg border p-4 text-sm">
          The wording was checked against the regulator&apos;s published text
          {rules?.wording_checked_on ? ` on ${formatLongDate(rules.wording_checked_on)}` : ''}. It has not been
          reviewed by a lawyer. Read it before you send it and change anything that does not fit.{' '}
          {rules?.notice}
        </p>
      ) : (
        <p
          role="note"
          data-testid="draft-wording-notice"
          className="mt-6 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
        >
          <strong>Draft wording, not yet checked against the legislation.</strong> Read it before
          you send it and change anything that does not fit. {rules?.notice}
        </p>
      )}

      {request.letter.recipient.email && (
        <div className="mt-6 text-sm">
          <p className="text-muted-foreground text-xs tracking-wide uppercase">Email it to</p>
          <p data-testid="recipient-email" className="mt-1 break-all">
            {request.letter.recipient.email}
          </p>
        </div>
      )}

      {request.letter.recipient.postalAddress && (
        <div className="mt-6 text-sm">
          <p className="text-muted-foreground text-xs tracking-wide uppercase">Post it to</p>
          <address data-testid="postal-address" className="mt-1 whitespace-pre-line not-italic">
            {request.letter.recipient.postalAddress}
          </address>
        </div>
      )}

      {request.status === 'draft' ? (
        <>
          <LetterEditor id={request.id} subject={request.letter.subject} body={request.letter.body} serverToday={today} />
          <DiscardDraft id={request.id} />
        </>
      ) : (
        <SentLetter subject={request.letter.subject} body={request.letter.body} />
      )}
    </section>
  )
}
