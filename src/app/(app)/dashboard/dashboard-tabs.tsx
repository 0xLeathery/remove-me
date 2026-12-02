import Link from 'next/link'

const tab = 'rounded-md px-3 py-1.5 text-sm'
const current = `${tab} bg-muted font-medium`
const other = `${tab} text-muted-foreground hover:text-foreground underline underline-offset-4`

/**
 * The two dashboards of a vault that holds more than one person: the
 * active person's own, and "Everyone". Neither address names a person:
 * `/dashboard` is whoever the session works on.
 */
export function DashboardTabs({ firstName, showing }: { firstName: string; showing: 'person' | 'everyone' }) {
  return (
    <nav aria-label="Whose requests" data-testid="dashboard-tabs" className="mt-4 flex flex-wrap gap-2">
      <Link
        href="/dashboard"
        prefetch={false}
        aria-current={showing === 'person' ? 'page' : undefined}
        className={showing === 'person' ? current : other}
      >
        {firstName}
      </Link>
      <Link
        href="/dashboard/everyone"
        prefetch={false}
        aria-current={showing === 'everyone' ? 'page' : undefined}
        className={showing === 'everyone' ? current : other}
      >
        Everyone
      </Link>
    </nav>
  )
}
