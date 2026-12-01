import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { formatLongDate, todayIso } from '@/lib/dates'
import { getProfileById } from '@/lib/db/repositories/profiles'
import { getRequest, type RequestRecord } from '@/lib/db/repositories/requests'
import {
  brokerName,
  getBroker,
  getRulePack,
  regimeOf,
  webFormChannel,
  type FormFieldValue,
  type RulePack,
} from '@/lib/registry'
import { disclosedDetails, formFieldValues, type Disclosed } from '@/lib/requests/disclosed'
import { isOverdue } from '@/lib/requests/due'
import { STATUS_LABELS, channelLabel, kindAsks, kindLabel } from '@/lib/requests/labels'
import { requestOptions } from '@/lib/requests/prepare'
import { wordingChanged, wordingChecked } from '@/lib/requests/wording'
import { requireUnlocked } from '@/lib/vault'
import { DiscardDraft } from './discard-draft'
import { LetterEditor } from './letter-editor'
import { SentLetter } from './sent-letter'
import { WebFormGuide, type GuideDetail, type GuideField } from './web-form-guide'
import { WordingNotice } from './wording-notice'

export const metadata = { title: 'Request | remove-me' }

/** What the broker's form takes in each kind of field, in words. */
const FIELD_TAKES: Record<FormFieldValue, string> = {
  first_name: 'first name',
  last_name: 'last name',
  full_name: 'name',
  email: 'email address',
  phone: 'phone number',
  address: 'address',
  none: '',
}

/**
 * A request that goes through the broker's own web form. The form's link
 * and fields come from the registry files in memory; the link recorded
 * with the request is used only when the broker has left the registry.
 */
function WebFormSection({
  request,
  disclosed,
  country,
  rules,
  today,
}: {
  request: RequestRecord
  disclosed: Disclosed
  /** The country whose forms these are, for writing a phone number the local way. */
  country: string
  /** The rule pack of the person's regime, to see how else this request could go. */
  rules: RulePack | null
  today: string
}) {
  const broker = getBroker(request.brokerSlug)
  const form = broker ? webFormChannel(broker) : null
  // Whether the form is the broker's only channel for this kind of request.
  const channels =
    broker && rules ? requestOptions(broker, rules).find((option) => option.kind === request.kind)?.channels : undefined
  const onlyChannel = channels?.length === 1 && channels[0] === 'web_form'
  const correction = request.kind === 'correction' ? request.letter.correction : undefined
  const recorded = request.letter.recipient.formUrl
  const formUrl = form?.url ?? (recorded?.startsWith('https://') ? recorded : null)
  const name = broker?.name ?? brokerName(request.brokerSlug) ?? request.brokerSlug

  if (request.status !== 'draft') {
    return (
      <div className="mt-6 max-w-2xl space-y-2 text-sm">
        <p data-testid="submitted-note">
          You recorded that you submitted {name}’s own web form
          {request.sentAt ? ` on ${formatLongDate(request.sentAt)}` : ''}. This app did not submit
          it and holds no copy of what the form sent.
        </p>
        {formUrl && (
          <p>
            The form:{' '}
            <a href={formUrl} target="_blank" rel="noreferrer noopener" className="break-all underline underline-offset-4">
              {formUrl}
            </a>
          </p>
        )}
        {correction && (
          <div>
            <p>The correction you prepared to copy into it:</p>
            <p data-testid="correction-text" className="mt-1 rounded-lg border p-3 break-words whitespace-pre-wrap">
              {correction}
            </p>
          </div>
        )}
      </div>
    )
  }

  const values = formFieldValues(disclosed, country)
  const fields: GuideField[] | null =
    form?.form_fields?.map((field) => ({
      label: field.label,
      required: field.required,
      mapped: field.value !== 'none',
      takes: FIELD_TAKES[field.value],
      values: values[field.value],
    })) ?? null

  // With the fields recorded: the chosen details no field takes. Without:
  // everything chosen, with the name also split the way forms usually ask.
  const taken = new Set(form?.form_fields?.map((field) => field.value) ?? [])
  const details: GuideDetail[] = fields
    ? disclosed.list.filter(
        (detail) =>
          detail.label === 'Former name' ||
          detail.label === 'Other email' ||
          (detail.label === 'Phone' && !taken.has('phone')) ||
          (detail.label === 'Address' && !taken.has('address'))
      )
    : [
        ...values.first_name.map((value) => ({ label: 'First name', value })),
        ...values.last_name.map((value) => ({ label: 'Last name', value })),
        ...disclosed.list.filter((detail) => detail.label !== 'Name' && detail.label !== 'Phone'),
        ...values.phone.map((value) => ({ label: 'Phone', value })),
      ]

  return (
    <WebFormGuide
      id={request.id}
      brokerName={name}
      onlyChannel={onlyChannel}
      asks={kindAsks(request.kind)}
      correction={correction}
      formUrl={formUrl}
      fields={fields}
      details={details}
      serverToday={today}
    />
  )
}

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const vault = await requireUnlocked()
  const { id } = await params

  const request = await getRequest(vault, id)
  if (!request) notFound()

  const profile = await getProfileById(vault, request.profileId)
  const regime = profile ? regimeOf(profile.jurisdiction) : null
  const rules = regime ? getRulePack(regime) : null
  const today = todayIso()
  // The notice follows the template version that wrote this request, not
  // whatever the template says today.
  const checked = wordingChecked(request, rules)
  const checkedOn = rules?.wording_checked_on ? formatLongDate(rules.wording_checked_on) : undefined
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

      {request.channel === 'web_form' ? (
        <WebFormSection request={request} disclosed={disclosed} country={regime ?? ''} rules={rules} today={today} />
      ) : (
        <>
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
            <LetterEditor
              id={request.id}
              refToken={request.refToken}
              recipientEmail={request.channel === 'email' ? request.letter.recipient.email : undefined}
              subject={request.letter.subject}
              body={request.letter.body}
              templateBody={request.letter.templateBody}
              wording={{ checked, checkedOn, notice: rules?.notice }}
              serverToday={today}
            />
          ) : (
            <>
              <div className="mt-6">
                <WordingNotice
                  state={
                    wordingChanged(request.letter.body, request.letter.templateBody)
                      ? 'changed'
                      : checked
                        ? 'checked'
                        : 'unchecked'
                  }
                  checkedOn={checkedOn}
                  notice={rules?.notice}
                />
              </div>
              <SentLetter subject={request.letter.subject} body={request.letter.body} />
            </>
          )}
        </>
      )}

      {request.status === 'draft' && <DiscardDraft id={request.id} />}
    </section>
  )
}
