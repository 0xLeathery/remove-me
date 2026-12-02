import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatLongDate } from '@/lib/dates'
import { getRequestSummary } from '@/lib/db/repositories/requests'
import { STATUS_LABELS, kindLabel } from '@/lib/requests/labels'
import type { ProfileVault } from '@/lib/profile/scope'
import { isSealedValueError } from '@/lib/vault'
import { UnreadableValue } from '../../unreadable-value'
import { DiscardDraft } from './discard-draft'

/**
 * Shown in place of a request's page (or its complaint's, or the
 * regulator's) when a sealed value of that request cannot be opened: the
 * stored content is damaged, or was changed outside the app.
 *
 * It says that this one request cannot be read and that the rest of the
 * vault is not affected, which is true: every other row is sealed on its
 * own, and the lists never open a request's content. What can still be
 * said of the request comes from its readable columns (the broker, the
 * kind, the state, the reference code, the dates).
 *
 * Nothing is repaired or changed here. A draft can be discarded, as any
 * draft can; a request that was sent stays as a record.
 */
export function UnreadableRequest({ vault, id }: { vault: ProfileVault; id: string }) {
  // Only the active person's: a damaged request of anyone else is "not found" like any other of theirs.
  const summary = getRequestSummary(vault, id)
  if (!summary) notFound()

  return (
    <section aria-labelledby="page-heading">
      <p className="text-sm">
        <Link href="/requests" prefetch={false} className="text-muted-foreground underline underline-offset-4">
          All requests
        </Link>
      </p>
      <h1 id="page-heading" className="mt-2 text-2xl font-bold tracking-tight">
        Request to {summary.brokerName}
      </h1>

      <div
        role="alert"
        data-testid="request-unreadable"
        className="mt-6 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
      >
        <p>
          <strong>This request cannot be read.</strong> Its stored content could not be opened with this
          vault’s key. The part of the file that holds it has been damaged, or was changed outside this
          app.
        </p>
        <p className="mt-2">
          <strong>The rest of the vault is not affected.</strong> Your profile and your other requests
          are stored separately and open as usual. Nothing was changed by showing this page.
        </p>
        <p className="mt-2">
          If you have a backup from before this happened, the request is readable there. To look at
          one, restore it on an install of this app that has no vault.
        </p>
      </div>

      <dl className="mt-6 grid max-w-2xl grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">Reference</dt>
          <dd data-testid="request-ref" className="mt-1 font-mono">
            {summary.refToken}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">State</dt>
          <dd data-testid="request-status" className="mt-1">
            {STATUS_LABELS[summary.status]}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs tracking-wide uppercase">Asks them to</dt>
          <dd className="mt-1">{kindLabel(summary.kind)}</dd>
        </div>
        {summary.sentAt && (
          <div>
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">Sent</dt>
            <dd className="mt-1">
              <time dateTime={summary.sentAt}>{formatLongDate(summary.sentAt)}</time>
            </dd>
          </div>
        )}
        {summary.dueAt && (
          <div>
            <dt className="text-muted-foreground text-xs tracking-wide uppercase">Reply due</dt>
            <dd className="mt-1">
              <time dateTime={summary.dueAt}>{formatLongDate(summary.dueAt)}</time>
            </dd>
          </div>
        )}
      </dl>
      <p className="text-muted-foreground mt-4 max-w-2xl text-sm">
        These few facts are kept apart from the request’s content, which is why they can still be shown.
        The letter, who it went to, what it disclosed and any notes cannot.
      </p>

      {summary.status === 'draft' && <DiscardDraft id={id} />}
    </section>
  )
}

/**
 * Renders a page of one request, and a notice in its place when a sealed
 * value turns out not to open while the page is being put together: the
 * notice above when it is the request itself (its content, or a note of
 * its history), and the general one, which says which kind of thing it
 * was, when it is something else the page needs (one of the person's
 * details, their name). Every other error (a redirect to the unlock
 * screen, "not found", a real fault) passes through untouched.
 */
export async function orUnreadable(
  vault: ProfileVault,
  id: string,
  render: () => Promise<React.ReactNode>
): Promise<React.ReactNode> {
  try {
    return await render()
  } catch (error) {
    if (!isSealedValueError(error)) throw error
    if (error.table === 'requests' || error.table === 'request_events') return <UnreadableRequest vault={vault} id={id} />
    return <UnreadableValue table={error.table} />
  }
}
