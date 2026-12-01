import Link from 'next/link'
import { RequestsTable } from '@/components/requests/requests-table'
import { todayIso } from '@/lib/dates'
import { getProfile } from '@/lib/db/repositories/profiles'
import { listRequestSummaries } from '@/lib/db/repositories/requests'
import { isOverdue } from '@/lib/requests/due'
import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'Dashboard | remove-me' }

const link = 'underline underline-offset-4'

export default async function DashboardPage() {
  const vault = await requireUnlocked()

  const profile = await getProfile(vault)
  const requests = listRequestSummaries()
  const today = todayIso()

  const drafts = requests.filter((request) => request.status === 'draft').length
  const overdue = requests.filter((request) => isOverdue(request, today)).length
  const waiting = requests.filter((request) => request.status === 'sent').length - overdue

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Dashboard
      </h1>

      {!profile && (
        <p className="mt-4">
          Start by saving your{' '}
          <Link href="/profile" prefetch={false} className={link}>
            profile
          </Link>
          : the letters need your name and a contact email.
        </p>
      )}

      {profile && requests.length === 0 && (
        <p className="mt-4">
          No requests yet. Choose a broker on the{' '}
          <Link href="/brokers" prefetch={false} className={link}>
            Brokers
          </Link>{' '}
          page to prepare your first letter.
        </p>
      )}

      {requests.length > 0 && (
        <>
          <dl className="mt-6 grid max-w-xl grid-cols-3 gap-4">
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-xs tracking-wide uppercase">Drafts</dt>
              <dd data-testid="count-drafts" className="mt-1 text-2xl font-semibold">{drafts}</dd>
            </div>
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-xs tracking-wide uppercase">Waiting for a reply</dt>
              <dd data-testid="count-waiting" className="mt-1 text-2xl font-semibold">{waiting}</dd>
            </div>
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-xs tracking-wide uppercase">Overdue</dt>
              <dd data-testid="count-overdue" className="mt-1 text-2xl font-semibold">{overdue}</dd>
            </div>
          </dl>
          <RequestsTable requests={requests} today={today} />
        </>
      )}
    </section>
  )
}
