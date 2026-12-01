'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonChangedReload, PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { useToday } from '@/lib/use-today'
import { dismissRecheckAction, prepareAgainAction, type LetterState } from './actions'

const initialState: LetterState = {}

/**
 * The two answers to a reminder to check a broker again, on the dashboard
 * and on the request's own page:
 *
 * - "Prepare a new request": a normal draft for the same broker, kind and
 *   channel, linked to this request. Nothing is sent.
 * - "Not needed": recorded on this request; the reminder does not return.
 *
 * Both send the date of the person's own device, which decides (on the
 * server) whether the reminder is due. When a new request cannot be
 * prepared as the old one went, the answer says why and links to the
 * broker's prepare form.
 */
export function RecheckActions({
  id,
  brokerName,
  refToken,
  serverToday,
}: {
  /** The request that is done. */
  id: string
  brokerName: string
  refToken: string
  serverToday: string
}) {
  const today = useToday(serverToday)
  const [prepared, prepareAction, preparing] = useActionState(prepareAgainAction, initialState)
  const [dismissed, dismissAction, dismissing] = useActionState(dismissRecheckAction, initialState)
  const busy = preparing || dismissing
  const error = prepared.error ?? dismissed.error

  return (
    // Off until the page's scripts have loaded: the date both forms send is filled in by script.
    <ScriptFields label={`Answer the reminder for ${brokerName}, ${refToken}`} className="w-full">
      <div className="flex flex-wrap gap-2">
        <form action={prepareAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="today" value={today} />
          <PersonField />
          <Button type="submit" size="sm" disabled={busy} aria-label={`Prepare a new request: ${brokerName}, ${refToken}`}>
            {preparing ? 'Preparing…' : 'Prepare a new request'}
          </Button>
        </form>
        <form action={dismissAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="today" value={today} />
          <PersonField />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={busy}
            aria-label={`Not needed: ${brokerName}, ${refToken}`}
          >
            Not needed
          </Button>
        </form>
      </div>
      {error && (
        <p role="alert" data-testid="recheck-error" className="text-destructive mt-2 text-sm">
          {error}{' '}
          {prepared.prepareHref && (
            <Link
              href={prepared.prepareHref}
              prefetch={false}
              data-testid="recheck-prepare-form"
              className="text-foreground underline underline-offset-4"
            >
              Open the prepare form for {brokerName}
            </Link>
          )}
        </p>
      )}
      <PersonChangedReload answers={busy ? [] : [prepared, dismissed]} />
    </ScriptFields>
  )
}
