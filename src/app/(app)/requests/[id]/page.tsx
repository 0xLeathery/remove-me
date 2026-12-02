import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PersonPage } from '@/components/profile/person-mark'
import { formatLongDate, todayIso } from '@/lib/dates'
import { getProfileById } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import { getRequest, getRequestSummary, listFollowUps, type RequestRecord } from '@/lib/db/repositories/requests'
import {
  brokerName,
  getBroker,
  getRulePack,
  isVerified,
  regimeOf,
  webFormChannel,
  webFormChannels,
  type FormField,
  type FormFieldValue,
  type RulePack,
} from '@/lib/registry'
import {
  REASON_MAX_LENGTH,
  complaintNeedsReason,
  complaintRecipient,
  staleComplaintReply,
} from '@/lib/requests/complaint'
import {
  checkLetterDetails,
  disclosedRecord,
  formExtras,
  formFieldValues,
  detailsStamp,
  webFormDisclosure,
  type Disclosed,
} from '@/lib/requests/disclosed'
import { STATUS_LABELS, channelLabel, kindAsks, kindLabel } from '@/lib/requests/labels'
import { recheckDate, repliesFor, type Trackable } from '@/lib/requests/lifecycle'
import { requestOptions } from '@/lib/requests/prepare'
import { checkRecipient } from '@/lib/requests/recipient'
import { NOTE_MAX_LENGTH, sentDateCorrectable } from '@/lib/requests/replies'
import { eventLabel } from '@/lib/requests/timeline'
import { getTemplateVersion } from '@/lib/requests/templates'
import { contactEmailSince } from '@/lib/requests/recheck'
import { versionOf } from '@/lib/requests/version'
import { wordingChanged, wordingChecked } from '@/lib/requests/wording'
import { requireProfile } from '@/lib/profile/guard'
import type { ProfileVault } from '@/lib/profile/scope'
import { ComplaintOffer } from './complaint-offer'
import { CorrectSentDate } from './correct-sent-date'
import { DetailsNotice } from './details-notice'
import { DiscardDraft } from './discard-draft'
import { LetterEditor } from './letter-editor'
import { OverdueBadge } from './overdue-badge'
import { RecipientNotice } from './recipient-notice'
import { RegulatorOffer } from './regulator-offer'
import { RecheckOffer } from './recheck-offer'
import { ReplyForm } from './reply-form'
import { SentLetter } from './sent-letter'
import { Timeline } from './timeline'
import { orUnreadable } from './unreadable-request'
import { WebFormGuide, type GuideDetail, type GuideField } from './web-form-guide'
import { WordingNotice } from './wording-notice'

export const metadata = { title: 'Request | remove-me' }

/** What the broker's form takes in each kind of field, in words. */
const FIELD_TAKES: Record<FormFieldValue, string> = {
  first_name: 'first name',
  middle_name: 'middle name',
  last_name: 'last name',
  full_name: 'name',
  email: 'email address',
  phone: 'phone number',
  address: 'address',
  address_line1: 'address',
  address_line2: 'address',
  locality: 'address',
  region: 'address',
  postcode: 'address',
  country: 'country',
  none: '',
}

/** The fields that take a chosen address, whole or in parts. */
const ADDRESS_FIELDS: readonly FormFieldValue[] = ['address', 'address_line1', 'address_line2', 'locality', 'region', 'postcode']

/**
 * What a field of the form is given, and what to say when it is given
 * nothing for a reason of its own (the page's usual sentence is "You did
 * not choose ... for this request", which is wrong for these).
 */
function fieldValues(
  field: FormField,
  values: Record<FormFieldValue, string[]>,
  extras: ReturnType<typeof formExtras>
): { values: string[]; note?: string } {
  if (field.value === 'middle_name') {
    if (extras.middleName) return { values: [extras.middleName] }
    return {
      values: [],
      note: field.required
        ? 'Your profile has no middle name. Leave it empty, or type what the form will accept.'
        : 'This app gives a middle name only where a form requires one. Leave it empty unless you want the broker to have it.',
    }
  }
  if (field.value === 'address_line2' && values.address_line2.length === 0 && values.address_line1.length > 0) {
    return { values: [], note: 'The address you chose has no second line. Leave it empty.' }
  }
  return { values: values[field.value] }
}

/**
 * A request that goes through the broker's own web form. The form's link
 * and fields come from the registry files in memory; the link recorded
 * with the request is used only when the broker has left the registry.
 */
function WebFormSection({
  request,
  disclosed,
  rules,
  today,
}: {
  request: RequestRecord
  /** The chosen details as the profile has them now. Only a draft needs them. */
  disclosed: Disclosed | null
  /** The rule pack of the person's regime, to see how else this request could go. */
  rules: RulePack | null
  today: string
}) {
  const broker = getBroker(request.brokerSlug)
  const recorded = request.letter.recipient.formUrl
  // A draft follows the registry: the form for this kind of request (an
  // entry may have a form for each kind). A request that was submitted
  // went through the form whose link it recorded, when the entry still
  // has that form.
  const form = !broker
    ? null
    : request.status === 'draft'
      ? webFormChannel(broker, request.kind)
      : (webFormChannels(broker).find((channel) => channel.url === recorded) ?? webFormChannel(broker, request.kind))
  // Whether the form is the broker's only channel for this kind of request.
  const channels =
    broker && rules ? requestOptions(broker, rules).find((option) => option.kind === request.kind)?.channels : undefined
  const onlyChannel = channels?.length === 1 && channels[0] === 'web_form'
  const correction = request.kind === 'correction' ? request.letter.correction : undefined
  const formUrl = form?.url ?? (recorded?.startsWith('https://') ? recorded : null)
  const name = broker?.name ?? brokerName(request.brokerSlug) ?? request.brokerSlug

  if (request.status !== 'draft' || !disclosed) {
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

  const values = formFieldValues(disclosed)
  const extras = formExtras(disclosed, form?.form_fields)
  const fields: GuideField[] | null =
    form?.form_fields?.map((field) => ({
      label: field.label,
      required: field.required,
      mapped: field.value !== 'none',
      takes: FIELD_TAKES[field.value],
      ...fieldValues(field, values, extras),
    })) ?? null

  // With the fields recorded: the chosen details no field takes. Without:
  // everything chosen, with the name also split the way forms usually ask.
  const taken = new Set(form?.form_fields?.map((field) => field.value) ?? [])
  const takesAddress = ADDRESS_FIELDS.some((value) => taken.has(value))
  const details: GuideDetail[] = fields
    ? disclosed.list.filter(
        (detail) =>
          detail.label === 'Former name' ||
          detail.label === 'Other email' ||
          (detail.label === 'Phone' && !taken.has('phone')) ||
          (detail.label === 'Address' && !takesAddress)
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
      version={versionOf(request)}
      // What this page shows of the person, as one stamp: "I've submitted it" records exactly this list, or nothing.
      detailsShown={detailsStamp(disclosed.list)}
      brokerName={name}
      onlyChannel={onlyChannel}
      asks={kindAsks(request.kind)}
      correction={correction}
      formUrl={formUrl}
      formNote={form?.form_note ?? null}
      fields={fields}
      details={details}
      serverToday={today}
    />
  )
}

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  // The active person's requests only: anyone else's is "not found" here.
  const { vault, mark } = await requireProfile()
  const { id } = await params
  // A request whose sealed content does not open gets a page that says so, not an error page.
  return <PersonPage mark={mark}>{await orUnreadable(vault, id, () => requestPage(vault, id))}</PersonPage>
}

async function requestPage(vault: ProfileVault, id: string) {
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
  const isDraft = request.status === 'draft'
  const record = await disclosedRecord(vault, request)
  // A draft letter carries the details it was written with. If the profile no longer gives them, say so.
  const letterDetails = await checkLetterDetails(vault, request)
  // A draft is checked against the registry as it is now; a sent request went where it went.
  const recipient = isDraft ? checkRecipient(request, getBroker(request.brokerSlug)) : ({ state: 'current' } as const)
  const name = brokerName(request.brokerSlug) ?? request.brokerSlug
  const viaForm = request.channel === 'web_form'

  const events = await listRequestEvents(vault, request.id)
  const standing: Trackable = {
    status: request.status,
    dueAt: request.dueAt,
    complaintSentAt: request.complaintSentAt,
    complaintDueAt: request.complaintDueAt,
    events: events.map((event) => ({ type: event.type, occurredAt: event.occurredAt })),
  }
  const replies = repliesFor(standing)
  const regulator = rules?.regulator_complaint?.short_name
  // A request that is done: the day after which the app reminds the person to check this broker again.
  const recheckDays = rules?.recheck_days ?? null
  const recheckAt = recheckDate(standing, recheckDays)
  // The two ends of "prepared again from a reminder", by reference code, for the timeline. Both are this person's.
  const follows = request.parentRequestId ? getRequestSummary(vault, request.parentRequestId)?.refToken : undefined
  const followedBy = listFollowUps(vault, request.id).map((followUp) => followUp.refToken)
  // A draft made from a reminder: whether it gives another contact email than the earlier request gave.
  const emailSince = request.status === 'draft' ? await contactEmailSince(vault, request) : null

  const disclosedBlock = (
    <div className="mt-6 max-w-2xl text-sm">
      <h2 className="text-muted-foreground text-xs tracking-wide uppercase">
        {isDraft ? 'Details this request discloses' : 'Details this request disclosed'}
      </h2>
      <dl data-testid="disclosed-details" className="mt-1 space-y-1">
        {record.list.map((detail, index) => (
          <div key={index} className="flex flex-wrap gap-x-2">
            <dt className="font-medium">{detail.label}:</dt>
            <dd className="break-all">{detail.value}</dd>
          </div>
        ))}
      </dl>
      {record.missing > 0 && (
        <p className="text-muted-foreground mt-1">
          {record.missing === 1 ? 'One detail' : `${record.missing} details`} chosen for this request{' '}
          {record.missing === 1 ? 'has' : 'have'} since been taken off your profile.
        </p>
      )}
      <p data-testid="disclosed-basis" className="text-muted-foreground mt-1">
        {isDraft && record.sealed ? (
          <>
            These are the details in the letter, as they were when it was written. The broker sees
            only what is in the letter you send.
          </>
        ) : isDraft ? (
          <>
            Chosen when the request was prepared, shown as your profile has them now. The broker sees
            only what is in the {viaForm ? 'form you submit' : 'letter you send'}.
          </>
        ) : record.sealed && viaForm ? (
          <>
            As they were when you recorded the form as submitted
            {request.sentAt ? ` on ${formatLongDate(request.sentAt)}` : ''}. Changing your profile
            afterwards does not change this record.
          </>
        ) : record.sealed ? (
          <>
            These are the details the letter carried, kept from when it was written
            {request.sentAt ? `; you recorded it as sent on ${formatLongDate(request.sentAt)}` : ''}.
            A detail you took out of the letter’s text before you sent it is not listed. Changing
            your profile does not change this record.
          </>
        ) : (
          <>
            These are your details as they are now. This request was recorded as sent before this
            app kept a copy of what each request disclosed, so it cannot show what they were then.
          </>
        )}
      </p>
    </div>
  )

  const letterBlock = (
    <>
      {recipient.state !== 'current' && (
        <RecipientNotice id={request.id} brokerName={name} channel={request.channel} check={recipient} />
      )}

      {recipient.state !== 'unavailable' && letterDetails.state === 'changed' && (
        <DetailsNotice
          id={request.id}
          check={letterDetails}
          canRewrite={
            getTemplateVersion(request.templateId, request.templateVersion) !== null &&
            (request.kind !== 'correction' || Boolean(request.letter.correction))
          }
          serverToday={today}
        />
      )}

      {recipient.state === 'unavailable' ? null : viaForm ? (
        <WebFormSection
          request={request}
          disclosed={isDraft ? await webFormDisclosure(vault, request) : null}
          rules={rules}
          today={today}
        />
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
              // A new address, or the letter written again, is a new letter to edit: start again from what is stored.
              key={`${request.letter.recipient.email ?? ''}\n${request.letter.recipient.postalAddress ?? ''}\n${request.letter.templateBody ?? ''}`}
              id={request.id}
              version={versionOf(request)}
              refToken={request.refToken}
              recipientEmail={request.channel === 'email' ? request.letter.recipient.email : undefined}
              subject={request.letter.subject}
              body={request.letter.body}
              templateBody={request.letter.templateBody}
              wording={{ kind: 'letter', checked, checkedOn, notice: rules?.notice }}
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
                  everChecked={checked}
                />
              </div>
              <SentLetter subject={request.letter.subject} body={request.letter.body} />
            </>
          )}
        </>
      )}
    </>
  )

  const historyBlock = (
    <section aria-labelledby="history-heading" className="mt-10">
      <h2 id="history-heading" className="text-lg font-semibold">
        What has happened
      </h2>
      <Timeline
        entries={events.map((event) => ({
          id: event.id,
          type: event.type,
          occurredAt: event.occurredAt,
          label: eventLabel(event, { channel: request.channel, regulator, follows, followedBy }),
          note: event.note,
        }))}
      />
      {replies.length > 0 && (
        // A new form after each recorded event: the note box starts empty again.
        <ReplyForm
          key={events.length}
          id={request.id}
          kinds={replies}
          noteMaxLength={NOTE_MAX_LENGTH}
          serverToday={today}
        />
      )}
      {request.sentAt && sentDateCorrectable({ ...standing, hasComplaint: Boolean(request.letter.complaint) }) && (
        <CorrectSentDate key={request.sentAt} id={request.id} sentAt={request.sentAt} serverToday={today} />
      )}
    </section>
  )

  // The complaint to the organisation: its state, its draft, or the offer to prepare one.
  const broker = getBroker(request.brokerSlug)
  const complaintDays = rules?.complaint_response_days
  const nextBlock = rules && complaintDays && (
    <>
      <ComplaintOffer
        // A reason typed for a complaint belongs to the request as it stood then.
        key={events.length}
        id={request.id}
        brokerName={name}
        standing={standing}
        hasDraft={Boolean(request.letter.complaint) && request.complaintSentAt === null}
        draftStale={
          request.letter.complaint !== undefined &&
          request.complaintSentAt === null &&
          staleComplaintReply(request.letter.complaint, standing.events) !== null
        }
        needsReason={complaintNeedsReason(standing.events)}
        hasAddress={complaintRecipient(request, broker) !== null}
        viaForm={viaForm}
        policyUrl={broker && isVerified(broker) ? broker.verification.source_url : null}
        regulator={rules.regulator}
        responseDays={complaintDays}
        reasonMaxLength={REASON_MAX_LENGTH}
        serverToday={today}
      />
      {rules.regulator_complaint && (
        <RegulatorOffer
          id={request.id}
          brokerName={name}
          standing={standing}
          regulator={rules.regulator_complaint.short_name}
          regulatorName={rules.regulator}
          serverToday={today}
        />
      )}
    </>
  )

  return (
    <section aria-labelledby="page-heading">
      <p className="text-sm">
        <Link href="/requests" prefetch={false} className="text-muted-foreground underline underline-offset-4">
          All requests
        </Link>
      </p>
      <h1 id="page-heading" className="mt-2 text-2xl font-bold tracking-tight">
        Request to {name}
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
              <OverdueBadge
                status={request.status}
                dueAt={request.dueAt}
                complaintSentAt={request.complaintSentAt}
                serverToday={today}
              />
            </dd>
          </div>
        )}
      </dl>

      {isDraft && follows && (
        // A draft has no timeline on its page yet: say here which request it follows. Text, not a link.
        <p data-testid="request-follows" className="text-muted-foreground mt-4 max-w-2xl text-sm">
          You prepared this request to check {name} again, after request{' '}
          <span className="font-mono">{follows}</span>, which they said was done.
          {emailSince && (
            <span data-testid="request-follows-email">
              {' '}
              It gives the contact email you have now, <strong className="break-all">{emailSince.now}</strong>.
              The earlier request gave <span className="break-all">{emailSince.earlier}</span>, so {name} will
              see another address than before, and their reply will come to the one you have now.
            </span>
          )}
        </p>
      )}

      {isDraft ? (
        <>
          {disclosedBlock}
          {letterBlock}
        </>
      ) : (
        <>
          {/* What stands now and what can be done next comes first; the record of what was sent, after. */}
          {nextBlock}
          {recheckAt && recheckDays && (
            <RecheckOffer
              id={request.id}
              brokerName={name}
              refToken={request.refToken}
              recheckAt={recheckAt}
              recheckDays={recheckDays}
              serverToday={today}
            />
          )}
          {historyBlock}
          <h2 className="mt-10 text-lg font-semibold">What you {viaForm ? 'submitted' : 'sent'}</h2>
          {disclosedBlock}
          {letterBlock}
        </>
      )}

      {isDraft && <DiscardDraft id={request.id} />}
    </section>
  )
}
