'use client'

import { useActionState, useState } from 'react'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { correctSentDateAction, type LetterState } from '../actions'

const initialState: LetterState = {}

/**
 * "Correct the sent date": for a sent request with nothing recorded since.
 * The due date moves with it, and the history says the date was corrected.
 */
export function CorrectSentDate({ id, sentAt, serverToday }: { id: string; sentAt: string; serverToday: string }) {
  const [state, formAction, pending] = useActionState(correctSentDateAction, initialState)
  const today = useToday(serverToday)
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(sentAt)
  const hydrated = useHydrated()

  if (!open) {
    return (
      <p className="mt-4">
        <Button type="button" variant="outline" size="sm" disabled={!hydrated} onClick={() => setOpen(true)}>
          Correct the sent date
        </Button>
      </p>
    )
  }

  return (
    <form action={formAction} method="post" className="mt-4 max-w-2xl rounded-xl border p-6">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="today" value={today} />
      <p className="text-muted-foreground text-sm">
        If you recorded the wrong day, put the right one here. The date the reply is due moves with
        it, and the history will say that the date was corrected.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="correctedSentDate">The day you sent it</Label>
          <Input
            id="correctedSentDate"
            name="sentDate"
            type="date"
            className="w-44"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save the corrected date'}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
        {!pending ? state.error : ''}
      </p>
      <PersonField answers={[pending ? null : state]} />
    </form>
  )
}
