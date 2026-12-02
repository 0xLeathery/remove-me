'use client'

import { useActionState, useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { noteTyping } from '@/components/vault/activity'
import { useUnsavedWarning } from '@/components/vault/unsaved-warning'
import type { ReplyKind } from '@/lib/requests/lifecycle'
import { REPLY_HINTS, REPLY_LABELS } from '@/lib/requests/timeline'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { recordReplyAction, type LetterState } from '../actions'

const initialState: LetterState = {}

/**
 * Records one thing that happened to a sent request: what, on which day,
 * and an optional note. The choices are the ones the request takes as it
 * stands; the server checks again.
 *
 * The page gives this form a new `key` after each recorded event, so it
 * starts empty again. Its boxes are off until the page's scripts have
 * loaded (`ScriptFields`).
 */
export function ReplyForm({
  id,
  kinds,
  noteMaxLength,
  serverToday,
}: {
  id: string
  /** The replies this request takes now, in the order to offer them. Never empty. */
  kinds: ReplyKind[]
  noteMaxLength: number
  serverToday: string
}) {
  const [state, formAction, pending] = useActionState(recordReplyAction, initialState)
  const today = useToday(serverToday)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const [kind, setKind] = useState<ReplyKind | ''>(kinds.length === 1 ? kinds[0] : '')
  const [note, setNote] = useState('')
  const hydrated = useHydrated()

  // A note that has been typed and not recorded is an unsaved entry.
  useUnsavedWarning(note.trim().length > 0 && !pending)

  return (
    <form action={formAction} method="post" className="mt-4 max-w-2xl">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="today" value={today} />
      <ScriptFields labelledBy="reply-legend" className="rounded-xl border p-6">
        <legend id="reply-legend" className="px-2 text-sm font-semibold">
          Record what happened
        </legend>
        <p className="text-muted-foreground text-sm">
          This only records it here, so you can see where the request stands. It tells the broker nothing.
        </p>

        <div role="radiogroup" aria-label="What happened" className="mt-4 space-y-3">
          {kinds.map((choice) => (
            <label key={choice} className="flex items-start gap-3 text-sm">
              <input
                type="radio"
                name="kind"
                value={choice}
                checked={kind === choice}
                onChange={() => setKind(choice)}
                className="mt-1"
              />
              <span>
                <span className="font-medium">{REPLY_LABELS[choice]}</span>
                <span className="text-muted-foreground block">{REPLY_HINTS[choice]}</span>
              </span>
            </label>
          ))}
        </div>

        <div className="mt-4 space-y-2">
          <Label htmlFor="replyDate">Date it happened</Label>
          <Input
            id="replyDate"
            name="date"
            type="date"
            className="w-44"
            value={pickedDate ?? today}
            onChange={(event) => setPickedDate(event.target.value)}
          />
        </div>

        <div className="mt-4 space-y-2">
          <Label htmlFor="replyNote">Note (optional)</Label>
          <textarea
            id="replyNote"
            name="note"
            rows={3}
            maxLength={noteMaxLength}
            className="border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
            value={note}
            onChange={(event) => {
              setNote(event.target.value)
              noteTyping()
            }}
          />
          <p className="text-muted-foreground text-xs">
            Stored encrypted, like the letter. Up to {noteMaxLength.toLocaleString('en-AU')} characters.
          </p>
        </div>

        <Button type="submit" className="mt-4" disabled={pending || !hydrated}>
          {pending ? 'Recording…' : 'Record it'}
        </Button>
        <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
          {!pending ? state.error : ''}
        </p>
        <PersonField answers={[pending ? null : state]} />
      </ScriptFields>
    </form>
  )
}
