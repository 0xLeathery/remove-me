'use client'

import { useActionState, useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatLongDate } from '@/lib/dates'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { clearOneOffDoneAction, markOneOffDoneAction, type OneOffState } from './actions'

const initialState: OneOffState = {}

/**
 * Under one action: "Done on ..." with a way to take that back, or a date
 * and "I've done this". Only the note of the day is kept (encrypted); the
 * app does nothing on the action's own site.
 */
export function ActionDone({
  actionId,
  title,
  doneOn,
  serverToday,
}: {
  actionId: string
  title: string
  doneOn: string | null
  serverToday: string
}) {
  const [markState, markAction, marking] = useActionState(markOneOffDoneAction, initialState)
  const [clearState, clearAction, clearing] = useActionState(clearOneOffDoneAction, initialState)
  const today = useToday(serverToday)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const hydrated = useHydrated()

  if (doneOn) {
    return (
      <form action={clearAction} method="post" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <input type="hidden" name="action" value={actionId} />
        <p data-testid="action-done">
          <strong>Done</strong> on <time dateTime={doneOn}>{formatLongDate(doneOn)}</time>.
        </p>
        <Button type="submit" variant="outline" size="sm" disabled={clearing || !hydrated}>
          {clearing ? 'Changing…' : 'Not done after all'}
        </Button>
        <p role="alert" aria-live="assertive" className="text-destructive text-sm empty:hidden">
          {!clearing ? clearState.error : ''}
        </p>
        <PersonField answers={[clearing ? null : clearState]} />
      </form>
    )
  }

  return (
    <form action={markAction} method="post" className="mt-4">
      <input type="hidden" name="action" value={actionId} />
      <input type="hidden" name="today" value={today} />
      <ScriptFields label={`Record that you have done this: ${title}`} className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor={`done-${actionId}`}>Date you did it</Label>
          <Input
            id={`done-${actionId}`}
            name="date"
            type="date"
            className="w-44"
            value={pickedDate ?? today}
            onChange={(event) => setPickedDate(event.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" disabled={marking || !hydrated} aria-label={`I’ve done this: ${title}`}>
          {marking ? 'Recording…' : 'I’ve done this'}
        </Button>
      </ScriptFields>
      <p role="alert" aria-live="assertive" className="text-destructive mt-2 min-h-5 text-sm">
        {!marking ? markState.error : ''}
      </p>
      <PersonField answers={[marking ? null : markState]} />
    </form>
  )
}
