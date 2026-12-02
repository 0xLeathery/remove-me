import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PersonPage } from '@/components/profile/person-mark'
import { addDays, formatLongDate, todayIso } from '@/lib/dates'
import { OUTCOME_MAX_LENGTH, regulatorComplaint } from '@/lib/requests/regulator'
import { requireProfile } from '@/lib/profile/guard'
import type { ProfileVault } from '@/lib/profile/scope'
import { orUnreadable } from '../unreadable-request'
import { RegulatorSheet } from './regulator-sheet'

export const metadata = { title: 'Complaint to the regulator | remove-me' }

const link = 'underline underline-offset-4'

/**
 * What the regulator's complaint form asks for, filled in from one request
 * and its timeline, for the person to paste into that form themselves.
 *
 * It can be prepared only once the complaint to the organisation was sent
 * and its due date has passed, or the organisation refused it. Before
 * that this address is "not found".
 *
 * A page that is only read has no date from the browser, and the person
 * may be a day ahead of this machine (a server in UTC, a person in
 * Australia). So this gate allows one day past the server's date. The
 * link to this page is shown, and "I've lodged it" is accepted, by the
 * person's own date.
 */
export default async function RegulatorPage({ params }: { params: Promise<{ id: string }> }) {
  // The active person's requests only: anyone else's is "not found" here.
  const { vault, mark } = await requireProfile()
  const { id } = await params
  // The text here is built from the request's sealed content: if that does not open, say so.
  return <PersonPage mark={mark}>{await orUnreadable(vault, id, () => regulatorPage(vault, id))}</PersonPage>
}

async function regulatorPage(vault: ProfileVault, id: string) {
  const today = todayIso()
  const sheet = await regulatorComplaint(vault, id, addDays(today, 1))
  if (!sheet.ok) notFound()

  return (
    <section aria-labelledby="page-heading">
      <p className="text-sm">
        <Link href={`/requests/${id}`} prefetch={false} className={`text-muted-foreground ${link}`}>
          Back to the request
        </Link>
      </p>
      <h1 id="page-heading" className="mt-2 text-2xl font-bold tracking-tight">
        Your {sheet.regulator} complaint about {sheet.brokerName}
      </h1>

      {sheet.lodged && (
        <p data-testid="lodged-note" className="mt-4 max-w-2xl rounded-lg border p-4 text-sm">
          You recorded that you lodged this with the {sheet.regulator}
          {sheet.lodgedOn ? ` on ${formatLongDate(sheet.lodgedOn)}` : ''}. This is what the app prepared
          for you; it holds no copy of what the form sent.
        </p>
      )}

      <div data-testid="regulator-notes" className="mt-4 max-w-2xl space-y-2 text-sm">
        <p>
          <strong>{sheet.notes.lodgesNothing}</strong>
        </p>
        <p>{sheet.notes.rule}</p>
        <p>{sheet.notes.withdraw}</p>
        <p>
          {sheet.notes.schemes}{' '}
          <a
            href={sheet.schemesUrl}
            target="_blank"
            rel="noreferrer noopener"
            data-testid="schemes-link"
            className={link}
          >
            What the {sheet.regulator} says about lodging a complaint
          </a>
          .
        </p>
        <p className="text-muted-foreground">
          This follows the {sheet.regulator}’s own pages as they were read on {formatLongDate(sheet.readOn)}. It
          is not legal advice, and it has not been reviewed by a lawyer. Read each part before you
          paste it, and change anything that is not right.
        </p>
      </div>

      <RegulatorSheet
        id={id}
        refToken={sheet.ref}
        regulator={sheet.regulator}
        sections={sheet.sections}
        formUrl={sheet.formUrl}
        outcomeMaxLength={OUTCOME_MAX_LENGTH}
        lodged={sheet.lodged}
        serverToday={today}
      />
    </section>
  )
}
