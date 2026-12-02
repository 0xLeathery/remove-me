import Link from 'next/link'
import { PersonPage } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { formatLongDate } from '@/lib/dates'
import { requireProfile } from '@/lib/profile/guard'
import {
  getRulePack,
  listUnverifiedBrokers,
  listVerifiedBrokers,
  regimeOf,
  type BrokerEntry,
  type Channel,
  type RulePack,
  type VerifiedBrokerEntry,
} from '@/lib/registry'
import {
  CHANNEL_LABELS,
  IDENTIFIER_NEED_LABELS,
  KIND_LABELS,
  categoryLabel,
  listInWords,
} from '@/lib/requests/labels'
import { requestOptions } from '@/lib/requests/prepare'

export const metadata = { title: 'Brokers | remove-me' }

const externalLink = 'underline underline-offset-4 break-all'
const term = 'text-muted-foreground text-xs tracking-wide uppercase'

/** Which kinds of request a channel takes, when its entry says (otherwise it takes all the entry honours). */
function ChannelKinds({ channel }: { channel: Channel }) {
  if (!channel.kinds) return null
  return (
    <p data-testid="channel-kinds" className="text-muted-foreground mt-1">
      Only for: {listInWords(channel.kinds.map((kind) => KIND_LABELS[kind].toLowerCase()))}.
    </p>
  )
}

function ChannelDetails({ channel }: { channel: Channel }) {
  if (channel.type === 'post') {
    return (
      <div>
        <p className="font-medium">{CHANNEL_LABELS.post}</p>
        <address className="text-muted-foreground mt-1 whitespace-pre-line not-italic">{channel.address}</address>
        <ChannelKinds channel={channel} />
      </div>
    )
  }
  if (channel.type === 'email') {
    return (
      <div>
        <p className="font-medium">{CHANNEL_LABELS.email}</p>
        <p className="text-muted-foreground mt-1 break-all">{channel.address}</p>
        <ChannelKinds channel={channel} />
      </div>
    )
  }
  return (
    <div>
      <p className="font-medium">{CHANNEL_LABELS.web_form}</p>
      <p className="mt-1">
        <a href={channel.url} target="_blank" rel="noreferrer noopener" className={externalLink}>
          {channel.url}
        </a>
      </p>
      {channel.form_fields ? (
        <p className="text-muted-foreground mt-1">
          The form asks for:{' '}
          {channel.form_fields.map((field) => (field.required ? `${field.label} (required)` : field.label)).join(', ')}.
        </p>
      ) : (
        <p className="text-muted-foreground mt-1">The fields of this form have not been recorded.</p>
      )}
      <ChannelKinds channel={channel} />
      {channel.form_note && <p className="text-muted-foreground mt-1">{channel.form_note}</p>}
    </div>
  )
}

function BrokerItem({ broker, rules }: { broker: VerifiedBrokerEntry; rules: RulePack | null }) {
  const headingId = `broker-${broker.slug}`
  const options = rules ? requestOptions(broker, rules) : []
  const needs = broker.identifiers_needed?.map((need) => IDENTIFIER_NEED_LABELS[need]) ?? []

  return (
    <li>
      <article aria-labelledby={headingId} className="rounded-xl border p-6">
        <h2 id={headingId} className="text-lg font-semibold">
          {broker.name}
        </h2>
        {broker.legal_name && <p className="text-muted-foreground text-sm">{broker.legal_name}</p>}

        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className={term}>How to reach it</dt>
            <dd className="mt-1 space-y-3">
              {broker.channels.map((channel, index) => (
                <ChannelDetails key={index} channel={channel} />
              ))}
            </dd>
          </div>
          <div>
            <dt className={term}>What you can ask for</dt>
            <dd className="mt-1">
              <ul className="list-disc pl-5">
                {broker.honours.map((kind) => (
                  <li key={kind}>{KIND_LABELS[kind]}</li>
                ))}
              </ul>
            </dd>
          </div>
          {(needs.length > 0 || broker.expected_days !== undefined) && (
            <div className="sm:col-span-2">
              <dt className={term}>What the broker says</dt>
              <dd className="mt-1 space-y-1">
                {needs.length > 0 && <p>It needs your {listInWords(needs)} to find your records.</p>}
                {broker.expected_days !== undefined && (
                  <p>
                    It takes about {broker.expected_days} {broker.expected_days === 1 ? 'day' : 'days'}.
                  </p>
                )}
              </dd>
            </div>
          )}
          {broker.limits.length > 0 && (
            <div className="sm:col-span-2">
              <dt className={term}>Limits</dt>
              <dd className="mt-1">
                <ul className="list-disc pl-5">
                  {broker.limits.map((limit) => (
                    <li key={limit}>{limit}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          {broker.notes && (
            <div className="sm:col-span-2">
              <dt className={term}>Notes</dt>
              <dd className="mt-1">{broker.notes}</dd>
            </div>
          )}
          <div className="sm:col-span-2">
            <dt className={term}>Where these details come from</dt>
            <dd className="mt-1 space-y-1">
              <p>
                Last verified{' '}
                <time dateTime={broker.verification.last_verified}>
                  {formatLongDate(broker.verification.last_verified)}
                </time>
                . {broker.verification.method}
              </p>
              <p>
                Source:{' '}
                <a
                  href={broker.verification.source_url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className={externalLink}
                >
                  {broker.verification.source_url}
                </a>
              </p>
            </dd>
          </div>
        </dl>

        <div className="mt-6">
          {options.length > 0 ? (
            <Button asChild>
              <Link
                href={`/brokers/${broker.slug}/prepare`}
                prefetch={false}
                aria-label={`Prepare request for ${broker.name}`}
              >
                Prepare request
              </Link>
            </Button>
          ) : (
            <p className="text-muted-foreground text-sm">
              There is no request this app can prepare for this broker yet. The details above let
              you write to it yourself.
            </p>
          )}
        </div>
      </article>
    </li>
  )
}

/**
 * Entries nobody has checked against the company's own site, whatever
 * country they are for. Closed until asked for, and read-only: a name, a
 * country, a site and a category, which is all such an entry holds. No
 * link, no contact detail and no way to prepare anything.
 */
function UnverifiedEntries({ entries }: { entries: BrokerEntry[] }) {
  const origins = [
    ...new Set(entries.map((entry) => (entry.verification.status === 'unverified' ? entry.verification.origin : ''))),
  ].filter(Boolean)

  return (
    <details data-testid="unverified-entries" className="mt-8 rounded-xl border p-6">
      <summary className="cursor-pointer text-sm font-medium">Show unverified entries ({entries.length})</summary>

      <div
        role="note"
        data-testid="unverified-warning"
        className="mt-4 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
      >
        <p>
          <strong>Nobody has checked these entries.</strong> The registry holds only each
          company’s name, site and kind of business: no way to reach it has been read from the
          company’s own site, so this app will not prepare a request for any of them. They are
          listed so you know which companies the registry has heard of.
        </p>
        {origins.map((origin) => (
          <p key={origin} className="mt-2">
            {origin}
          </p>
        ))}
      </div>

      <ul className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((entry) => (
          <li key={entry.slug} data-testid="unverified-entry">
            <span className="font-medium">{entry.name}</span>{' '}
            <span className="text-muted-foreground">({entry.jurisdictions.join(', ')})</span>
            <span className="text-muted-foreground block break-all">{entry.domains.join(', ')}</span>
            <span className="text-muted-foreground block">{categoryLabel(entry.category)}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

export default async function BrokersPage() {
  // First run: no profile yet, so start with the onboarding wizard.
  const { profile, mark } = await requireProfile()

  // Only entries checked against the company's own site, for the law that
  // applies where the active person lives: two people of one household may
  // live under different laws, and each sees their own list.
  const regime = regimeOf(profile.jurisdiction)
  const brokers = listVerifiedBrokers(regime)
  const rules = getRulePack(regime)
  const unverified = listUnverifiedBrokers()

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
          Brokers
        </h1>
        <p className="text-muted-foreground mt-2 max-w-2xl">
          Companies this app can help you write to. Each contact detail was read from the
          company&apos;s own site on the date shown. Links open the company&apos;s site in a new
          tab; this app never contacts a broker itself.
        </p>
        {rules && <p className="text-muted-foreground mt-2 text-sm">{rules.notice}</p>}

        {brokers.length === 0 ? (
          <p className="mt-6">No checked broker covers where your profile says you live yet.</p>
        ) : (
          <ul className="mt-6 space-y-4">
            {brokers.map((broker) => (
              <BrokerItem key={broker.slug} broker={broker} rules={rules} />
            ))}
          </ul>
        )}

        {unverified.length > 0 && <UnverifiedEntries entries={unverified} />}
      </section>
    </PersonPage>
  )
}
