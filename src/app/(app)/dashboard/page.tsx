import Link from 'next/link'
import { todayIso } from '@/lib/dates'
import { countProfiles } from '@/lib/db/repositories/profiles'
import { listRequestSummaries } from '@/lib/db/repositories/requests'
import { requireProfile } from '@/lib/profile/guard'
import { getRulePack, regimeOf } from '@/lib/registry'
import { DashboardBoard } from './dashboard-board'
import { DashboardTabs } from './dashboard-tabs'

export const metadata = { title: 'Dashboard | remove-me' }

const link = 'underline underline-offset-4'

export default async function DashboardPage() {
  // First run: no profile yet, so start with the onboarding wizard.
  const { vault, profile } = await requireProfile()
  const requests = listRequestSummaries(vault)
  const rules = getRulePack(regimeOf(profile.jurisdiction))

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Dashboard
      </h1>
      {/* A vault with one person has one dashboard, as before. */}
      {countProfiles() > 1 && <DashboardTabs firstName={profile.firstName} showing="person" />}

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
