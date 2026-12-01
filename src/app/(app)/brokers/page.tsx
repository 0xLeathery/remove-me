import Link from 'next/link'
import { formatLongDate } from '@/lib/dates'
import { requireProfile } from '@/lib/profile/guard'
import {
  getRulePack,
  letterChannel,
  listVerifiedBrokers,
  regimeOf,
  type BrokerEntry,
  type Channel,
} from '@/lib/registry'
import { CHANNEL_LABELS, KIND_LABELS } from '@/lib/requests/labels'
import { requireUnlocked } from '@/lib/vault'
import { PrepareButton } from './prepare-button'

export const metadata = { title: 'Brokers | remove-me' }

const externalLink = 'underline underline-offset-4 break-all'

function ChannelDetails({ channel }: { channel: Channel }) {
  if (channel.type === 'post') {
    return (
      <div>
        <p className="font-medium">{CHANNEL_LABELS.post}</p>
        <address className="text-muted-foreground mt-1 whitespace-pre-line not-italic">{channel.address}</address>
      </div>
    )
  }
  if (channel.type === 'email') {
    return (
      <div>
        <p className="font-medium">{CHANNEL_LABELS.email}</p>
        <p className="text-muted-foreground mt-1 break-all">{channel.address}</p>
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
    </div>
  )
}

function BrokerItem({ broker, hasProfile }: { broker: BrokerEntry; hasProfile: boolean }) {
  const headingId = `broker-${broker.slug}`
  const canWrite = letterChannel(broker) !== null
  const webForm = broker.channels.find((channel) => channel.type === 'web_form')

  return (
    <li>
      <article aria-labelledby={headingId} className="rounded-xl border p-6">
        <h2 id={headingId} className="text-lg font-semibold">
          {broker.name}
        </h2>
        {broker.legal_name && <p className="text-muted-foreground text-sm">{broker.legal_name}</p>}

        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">How to reach it</dt>
            <dd className="mt-1 space-y-3">
              {broker.channels.map((channel, index) => (
                <ChannelDetails key={index} channel={channel} />
              ))}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">What you can ask for</dt>
            <dd className="mt-1">
              <ul className="list-disc pl-5">
                {broker.honours.map((kind) => (
                  <li key={kind}>{KIND_LABELS[kind]}</li>
                ))}
              </ul>
            </dd>
          </div>
          {broker.limits.length > 0 && (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground text-xs tracking-wide uppercase">Limits</dt>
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
              <dt className="text-muted-foreground text-xs tracking-wide uppercase">Notes</dt>
              <dd className="mt-1">{broker.notes}</dd>
            </div>
          )}
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">Where these details come from</dt>
            {broker.verification.status === 'verified' ? (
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
            ) : (
              <dd className="mt-1">Not verified. {broker.verification.origin}</dd>
            )}
          </div>
        </dl>

        <div className="mt-6">
          {canWrite && hasProfile && <PrepareButton slug={broker.slug} brokerName={broker.name} />}
          {canWrite && !hasProfile && (
            <p className="text-sm">
              <Link href="/profile" prefetch={false} className="underline underline-offset-4">
                Save your profile
              </Link>{' '}
              to prepare a request for this broker.
            </p>
          )}
          {!canWrite && webForm?.type === 'web_form' && (
            <p className="text-muted-foreground text-sm">
              This broker takes requests only through its own web form, so there is no letter to
              prepare. Open the form link above and fill it in yourself. This app does not submit
              it and cannot track it yet.
            </p>
          )}
        </div>
      </article>
    </li>
  )
}

export default async function BrokersPage() {
  const vault = await requireUnlocked()

  // First run: no profile yet, so start with the onboarding wizard.
  const profile = await requireProfile(vault)
  // Only entries checked against the company's own site, for the law that
  // applies where the person lives.
  const regime = regimeOf(profile.jurisdiction)
  const brokers = listVerifiedBrokers(regime)
  const rules = getRulePack(regime)

  return (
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
        <p className="mt-6">The registry is empty.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {brokers.map((broker) => (
            <BrokerItem key={broker.slug} broker={broker} hasProfile={profile !== null} />
          ))}
        </ul>
      )}
    </section>
  )
}
