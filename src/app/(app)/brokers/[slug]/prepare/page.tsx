import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PersonPage } from '@/components/profile/person-mark'
import { todayIso } from '@/lib/dates'
import { listProfileDetails } from '@/lib/db/repositories/identifiers'
import { findOpenDraft } from '@/lib/db/repositories/requests'
import { requireProfile } from '@/lib/profile/guard'
import { formatPhone } from '@/lib/profile/phone'
import { getBroker, getRulePack, isVerified, regimeOf } from '@/lib/registry'
import { IDENTIFIER_NEED_LABELS, listInWords } from '@/lib/requests/labels'
import { requestName, requestOptions } from '@/lib/requests/prepare'
import { orUnreadableValue } from '../../../unreadable-value'
import { PrepareForm, type DetailChoice } from './prepare-form'

export const metadata = { title: 'Prepare request | remove-me' }

/**
 * The short form before a request is drafted: what to ask for, how it will
 * go, and exactly which of the person's details it will disclose. Above
 * it, the limits the broker's entry records.
 *
 * Only for a broker whose entry was checked against the company's own
 * site and that covers where the person lives. Anything else is "not found".
 */
export default function PrepareRequestPage({ params }: { params: Promise<{ slug: string }> }) {
  // The form lists the person's details: when one does not open, the page says that a detail cannot be read.
  return orUnreadableValue(() => prepareRequestPage(params))
}

async function prepareRequestPage(params: Promise<{ slug: string }>) {
  const { vault, profile, mark } = await requireProfile()
  const { slug } = await params

  const broker = getBroker(slug)
  if (!broker || !isVerified(broker)) notFound()

  const regime = regimeOf(profile.jurisdiction)
  const rules = getRulePack(regime)
  if (!rules || !broker.jurisdictions.includes(regime)) notFound()

  const options = requestOptions(broker, rules)
  const details = await listProfileDetails(vault, profile.id)
  const mailbox = details.emails.find((email) => email.isContactMailbox)

  // Everything beyond the name and the contact email is the person's choice.
  const choices: DetailChoice[] = [
    ...details.formerNames.map((item) => ({ id: item.id, group: 'Former name', value: item.value })),
    ...details.emails
      .filter((item) => !item.isContactMailbox)
      .map((item) => ({ id: item.id, group: 'Other email', value: item.value })),
    ...details.phones.map((item) => ({ id: item.id, group: 'Phone', value: formatPhone(item.value) })),
    ...details.addresses.map((item) => ({ id: item.id, group: 'Address', value: item.value })),
  ]

  const openDrafts: Record<string, string> = {}
  for (const option of options) {
    const draft = findOpenDraft(vault, broker.slug, option.kind)
    if (draft) openDrafts[option.kind] = draft
  }

  const needs = broker.identifiers_needed?.map((need) => IDENTIFIER_NEED_LABELS[need]) ?? []

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading" className="max-w-2xl">
        <p className="text-sm">
          <Link href="/brokers" prefetch={false} className="text-muted-foreground underline underline-offset-4">
            All brokers
          </Link>
        </p>
        <h1 id="page-heading" className="mt-2 text-2xl font-bold tracking-tight">
          Prepare a request to {broker.name}
        </h1>
        <p className="text-muted-foreground mt-2">
          Choose what to ask for and which of your details the request gives the broker. Nothing is
          sent: the next screen shows the result for you to read, change and send yourself.
        </p>
        <p className="text-muted-foreground mt-2 text-sm">{rules.notice}</p>

        {/* What the registry entry says a request to this company cannot do, before anything is prepared. */}
        {broker.limits.length > 0 && (
          <div role="note" data-testid="broker-limits" className="mt-4 rounded-lg border p-4 text-sm">
            <h2 className="font-semibold">Limits</h2>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {broker.limits.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
          </div>
        )}

        {options.length === 0 || !mailbox ? (
          <p className="mt-6">There is no request this app can prepare for this broker yet.</p>
        ) : (
          <PrepareForm
            slug={broker.slug}
            brokerName={broker.name}
            options={options}
            name={requestName(profile)}
            contactEmail={mailbox.value}
            choices={choices}
            needs={needs.length > 0 ? listInWords(needs) : null}
            openDrafts={openDrafts}
            serverToday={todayIso()}
          />
        )}
      </section>
    </PersonPage>
  )
}
