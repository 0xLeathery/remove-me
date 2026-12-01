'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { noteTyping } from '@/components/vault/activity'
import { useUnsavedWarning } from '@/components/vault/unsaved-warning'
import { letterText } from '@/lib/requests/letter-text'
import { wordingChanged, type ComplaintWordingSource } from '@/lib/requests/wording'
import { useToday } from '@/lib/use-today'
import {
  markComplaintSentAction,
  markSentAction,
  saveComplaintAction,
  saveDraftAction,
  type LetterState,
} from '../actions'
import { CopyLetterButton } from './copy-letter-button'
import { MailActions } from './mail-actions'
import { ComplaintWordingNotice, WordingNotice } from './wording-notice'

interface LetterEditorProps {
  id: string
  /** The request's reference code. */
  refToken: string
  /** The broker's email address, for a letter that goes by email. */
  recipientEmail?: string
  subject: string
  body: string
  /** The body as the template wrote it. Absent on requests made before it was recorded. */
  templateBody?: string
  /**
   * What may be said about the wording while the body is still the
   * template's: for a letter, whether it was checked against the regulator's
   * published text; for a complaint, which published template it is based on.
   */
  wording:
    | { kind: 'letter'; checked: boolean; checkedOn?: string; notice?: string }
    | { kind: 'complaint'; source: ComplaintWordingSource | null }
  /** The server's date, as `YYYY-MM-DD`. Used until the browser's own date is known. */
  serverToday: string
  /**
   * What is being edited: the request's own letter (the default), or the
   * complaint to the organisation that is kept with the request.
   */
  variant?: keyof typeof VARIANTS
}

const initialState: LetterState = {}

/** The same editor for the two letters a request can have. */
const VARIANTS = {
  request: {
    save: saveDraftAction,
    sent: markSentAction,
    label: 'Letter',
    legend: 'After you have sent it',
    help: 'This app does not send anything. Send the letter yourself, then record the date here so the reply can be tracked.',
    sentButton: 'I’ve sent it',
  },
  complaint: {
    save: saveComplaintAction,
    sent: markComplaintSentAction,
    label: 'Complaint',
    legend: 'After you have sent the complaint',
    help: 'This app does not send anything. Send the complaint yourself, then record the date here: its reply is due from that day.',
    sentButton: 'I’ve sent the complaint',
  },
} as const

/**
 * A draft letter, or a draft complaint: edit it, copy it, then say when it
 * was sent.
 *
 * Edits live only in this component until "Save changes" or "I've sent it".
 * While the person types, the server is told now and then, so the idle lock
 * does not close the vault under an unfinished edit (`noteTyping`), and
 * leaving the page with unsaved edits asks first (`useUnsavedWarning`).
 */
export function LetterEditor({
  id,
  refToken,
  recipientEmail,
  subject: initialSubject,
  body: initialBody,
  templateBody,
  wording,
  serverToday,
  variant = 'request',
}: LetterEditorProps) {
  const words = VARIANTS[variant]
  const [saveState, saveAction, saving] = useActionState(words.save, initialState)
  const [sentState, sentAction, marking] = useActionState(words.sent, initialState)
  const [subject, setSubject] = useState(initialSubject)
  const [body, setBody] = useState(initialBody)
  // The sent date starts as today on the person's own device, until they pick another.
  const today = useToday(serverToday)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const sentDate = pickedDate ?? today
  const [dirty, setDirty] = useState(false)
  const busy = saving || marking

  // Unsaved: edited since the last save, or the last save or "sent" was refused.
  useUnsavedWarning(dirty || (!busy && Boolean(saveState.error ?? sentState.error)))

  const edited = () => {
    setDirty(true)
    noteTyping()
  }

  return (
    <form className="mt-6 space-y-6" onSubmit={() => setDirty(false)}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="today" value={today} />

      {/* Follows the text box as it is typed in: one changed word and the claim is withdrawn. */}
      {wording.kind === 'complaint' ? (
        <ComplaintWordingNotice source={wording.source} changed={wordingChanged(body, templateBody)} />
      ) : (
        <WordingNotice
          state={wordingChanged(body, templateBody) ? 'changed' : wording.checked ? 'checked' : 'unchecked'}
          checkedOn={wording.checkedOn}
          notice={wording.notice}
          everChecked={wording.checked}
        />
      )}

      <div className="space-y-2">
        <Label htmlFor="subject">Subject</Label>
        <Input
          id="subject"
          name="subject"
          value={subject}
          onChange={(event) => {
            setSubject(event.target.value)
            edited()
          }}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="body">{words.label}</Label>
        <textarea
          id="body"
          name="body"
          rows={30}
          spellCheck
          className="border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 py-2 font-mono text-sm leading-relaxed shadow-xs outline-none focus-visible:ring-[3px]"
          value={body}
          onChange={(event) => {
            setBody(event.target.value)
            edited()
          }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <CopyLetterButton getText={() => letterText(subject, body)} />
        <Button type="submit" variant="outline" formAction={saveAction} disabled={busy}>
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
        <p role="status" aria-live="polite" className="text-sm">
          {!busy && !dirty && saveState.saved ? 'Changes saved.' : ''}
        </p>
        <p role="alert" aria-live="assertive" className="text-destructive text-sm">
          {!busy && !dirty ? saveState.error : ''}
        </p>
      </div>

      {recipientEmail && (
        <MailActions to={recipientEmail} refToken={refToken} subject={subject} body={body} what={variant} />
      )}

      <fieldset className="rounded-xl border p-6">
        <legend className="px-2 text-sm font-semibold">{words.legend}</legend>
        <p className="text-muted-foreground text-sm">{words.help}</p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <Label htmlFor="sentDate">Date sent</Label>
            <Input
              id="sentDate"
              name="sentDate"
              type="date"
              className="w-44"
              value={sentDate}
              onChange={(event) => setPickedDate(event.target.value)}
            />
          </div>
          <Button type="submit" formAction={sentAction} disabled={busy}>
            {marking ? 'Recording…' : words.sentButton}
          </Button>
        </div>
        <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
          {!busy ? sentState.error : ''}
        </p>
      </fieldset>
    </form>
  )
}
