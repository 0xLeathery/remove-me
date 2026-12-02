import { PersonPage } from '@/components/profile/person-mark'
import { formatLongDate, todayIso } from '@/lib/dates'
import { listOneOffActions } from '@/lib/one-off-actions'
import { requireProfile } from '@/lib/profile/guard'
import { orUnreadableValue } from '../unreadable-value'
import { ActionDone } from './action-done'

export const metadata = { title: 'Other things you can do | remove-me' }

const link = 'break-all underline underline-offset-4'

/**
 * One-off actions for the country the profile says the person lives in,
 * from the rule pack: what each is, the link to do it, and where and when
 * that was read. The person can note the day they did one.
 */
export default function OtherActionsPage() {
  // The record of what was done is sealed: when it does not open, the page says that, not that something failed.
  return orUnreadableValue(otherActionsPage)
}

async function otherActionsPage() {
  const { vault, profile, mark } = await requireProfile()
  const actions = await listOneOffActions(vault, profile)
  const today = todayIso()

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
          Other things you can do
        </h1>
        <p className="text-muted-foreground mt-2 max-w-2xl">
          Things you do once, outside any request to a broker. Each link opens the official site,
          where you do it yourself: this app does nothing there, and sends that site nothing. You
          can note here the day you did it.
        </p>

        {actions.length === 0 ? (
          <p data-testid="no-actions" className="mt-6">
            This app lists nothing of this kind for where your profile says you live.
          </p>
        ) : (
          <ul className="mt-6 max-w-2xl space-y-6">
            {actions.map(({ action, doneOn }) => (
              <li key={action.id} data-testid="one-off-action" data-action={action.id} className="rounded-xl border p-6">
                <h2 className="text-lg font-semibold">{action.title}</h2>
                <p data-testid="action-summary" className="mt-2 text-sm">
                  {action.summary}
                </p>
                <p className="mt-3 text-sm">
                  <a href={action.link} target="_blank" rel="noreferrer noopener" data-testid="action-link" className={link}>
                    {action.link}
                  </a>{' '}
                  <span className="text-muted-foreground">(opens that site in a new tab)</span>
                </p>
                <p className="text-muted-foreground mt-2 text-xs">
                  Read on {formatLongDate(action.read_on)} from{' '}
                  <a href={action.source_url} target="_blank" rel="noreferrer noopener" data-testid="action-source" className={link}>
                    {action.source_url}
                  </a>
                  . Check the site itself before you rely on this.
                </p>
                {/* A new form after each change, so the date box starts from today again. */}
                <ActionDone key={doneOn ?? 'not-done'} actionId={action.id} title={action.title} doneOn={doneOn} serverToday={today} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </PersonPage>
  )
}
