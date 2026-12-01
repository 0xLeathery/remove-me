import Link from 'next/link'
import { todayIso } from '@/lib/dates'
import { listRequestSummaries } from '@/lib/db/repositories/requests'
import { requireProfile } from '@/lib/profile/guard'
import { getRulePack, regimeOf } from '@/lib/registry'
import { requireUnlocked } from '@/lib/vault'
import { DashboardBoard } from './dashboard-board'

export const metadata = { title: 'Dashboard | remove-me' }

const link = 'underline underline-offset-4'

export default async function DashboardPage() {
  const vault = await requireUnlocked()

  // First run: no profile yet, so start with the onboarding wizard.
  const profile = await requireProfile(vault)
  const requests = listRequestSummaries()
  const rules = getRulePack(regimeOf(profile.jurisdiction))

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Dashboard
      </h1>

      {requests.length === 0 ? (
        <p className="mt-4">
          No requests yet. Choose a broker on the{' '}
          <Link href="/brokers" prefetch={false} className={link}>
            Brokers
          </Link>{' '}
          page to prepare your first letter.
        </p>
      ) : (
        <DashboardBoard
          requests={requests}
          regulator={rules?.regulator_complaint?.short_name ?? 'regulator'}
          serverToday={todayIso()}
        />
      )}
    </section>
  )
}
