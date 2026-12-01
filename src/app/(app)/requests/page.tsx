import Link from 'next/link'
import { PersonPage } from '@/components/profile/person-mark'
import { RequestsTable } from '@/components/requests/requests-table'
import { todayIso } from '@/lib/dates'
import { listRequestSummaries } from '@/lib/db/repositories/requests'
import { requireProfile } from '@/lib/profile/guard'

export const metadata = { title: 'Requests | remove-me' }

export default async function RequestsPage() {
  // First run: no profile yet, so start with the onboarding wizard.
  const { vault, mark } = await requireProfile()
  const requests = listRequestSummaries(vault)

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
          Requests
        </h1>
        <p className="text-muted-foreground mt-2">
          Every request you have prepared, newest first. Open one to read, edit or copy its letter.
        </p>

        {requests.length === 0 ? (
          <p className="mt-6">
            Nothing has been prepared yet. Choose a broker on the{' '}
            <Link href="/brokers" prefetch={false} className="underline underline-offset-4">
              Brokers
            </Link>{' '}
            page.
          </p>
        ) : (
          <RequestsTable requests={requests} serverToday={todayIso()} />
        )}
      </section>
    </PersonPage>
  )
}
