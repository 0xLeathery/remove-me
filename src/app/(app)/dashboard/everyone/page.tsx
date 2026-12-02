import { redirect } from 'next/navigation'
import { todayIso } from '@/lib/dates'
import { listPeople } from '@/lib/db/repositories/profiles'
import { listEveryoneSummaries } from '@/lib/db/repositories/requests'
import { PersonPage } from '@/components/profile/person-mark'
import { getShownPerson } from '@/lib/profile/guard'
import { shownName } from '@/lib/profile/types'
import { getRulePack, regimeOf } from '@/lib/registry'
import { recheckDate } from '@/lib/requests/lifecycle'
import { requireUnlocked } from '@/lib/vault'
import { DashboardBoard } from '../dashboard-board'
import { DashboardTabs } from '../dashboard-tabs'

export const metadata = { title: 'Everyone | Dashboard | remove-me' }

/**
 * "Everyone": where the requests of every person in the vault stand.
 *
 * This is the one page that reads across people, and it does so on
 * purpose. It shows, of each person, their first name and nothing else,
 * beside what the dashboard already shows of a request (broker, kind,
 * state, dates, reference code); nothing sealed of a request is opened.
 * A row leads to its request by switching to the person it belongs to,
 * through the same server action as the header's list.
 */
export default async function EveryonePage() {
  const vault = await requireUnlocked()
  // By first name; a person whose stored name does not open is listed as such, and their rows too.
  const people = await listPeople(vault)
  // Who is shown now, and the mark of that choice: the page is held to the header it is shown under (`PersonPage`).
  const { activeId, mark } = await getShownPerson(vault)
  // First run: no profile yet, so start with the onboarding wizard.
  if (activeId === null) redirect('/onboarding')
  // One person: their own dashboard is everyone's.
  if (people.length < 2) redirect('/dashboard')

  const owners = new Map(
    people.map((person) => [person.id, { profileId: person.id, firstName: shownName(person.firstName) }])
  )
  // The days before a done request's broker is checked again are those of each person's own rule pack.
  const recheckDays = new Map(
    people.map((person) => [person.id, getRulePack(regimeOf(person.jurisdiction))?.recheck_days ?? null])
  )
  const requests = listEveryoneSummaries().flatMap(({ profileId, ...request }) => {
    const owner = owners.get(profileId)
    return owner ? [{ ...request, owner, recheckAt: recheckDate(request, recheckDays.get(profileId)) }] : []
  })
  // Two people may live under different laws: each row names its own person's regulator.
  const regulators = Object.fromEntries(
    people.map((person) => [
      person.id,
      getRulePack(regimeOf(person.jurisdiction))?.regulator_complaint?.short_name ?? 'regulator',
    ])
  )

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
          Dashboard
        </h1>
        <DashboardTabs
          firstName={shownName(people.find((person) => person.id === activeId)?.firstName ?? null)}
          showing="everyone"
        />
        <p data-testid="everyone-note" className="text-muted-foreground mt-4 max-w-3xl text-sm">
          The requests of all {people.length} people in this vault. Opening one switches to the person
          it belongs to.
        </p>

        {requests.length === 0 ? (
          <p className="mt-4">Nobody has prepared a request yet.</p>
        ) : (
          <DashboardBoard requests={requests} regulator={regulators} serverToday={todayIso()} everyone />
        )}
      </section>
    </PersonPage>
  )
}
