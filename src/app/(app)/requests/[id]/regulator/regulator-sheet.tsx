'use client'

import { useActionState, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { ScriptFields } from '@/components/forms/script-fields'
import { PersonField } from '@/components/profile/person-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { noteTyping } from '@/components/vault/activity'
import { useUnsavedWarning } from '@/components/vault/unsaved-warning'
import type { RegulatorSection } from '@/lib/requests/templates'
import { useHydrated } from '@/lib/use-hydrated'
import { useToday } from '@/lib/use-today'
import { markLodgedAction, saveOutcomeAction, type LetterState } from '../../actions'
import { CopyValueButton } from '../copy-value-button'

const initialState: LetterState = {}

interface RegulatorSheetProps {
  id: string
  /** The request's reference code, used to name the text file. */
  refToken: string
  /** What the regulator is called for short. */
  regulator: string
  sections: RegulatorSection[]
  /** The regulator's own online complaint form. */
  formUrl: string
  outcomeMaxLength: number
  /** True once the person has recorded that they lodged it: nothing can be changed any more. */
  lodged: boolean
  serverToday: string
}

/** Everything as one piece of text: each heading, then what goes under it. */
export function sheetText(sections: readonly { heading: string; text: string }[]): string {
  return sections.map((section) => `${section.heading.toUpperCase()}\n\n${section.text}`).join('\n\n\n') + '\n'
}

/**
 * The text for the regulator's complaint form, a section for each thing
 * the form asks for, each with a Copy button. "Copy everything" and
 * "Download as a text file" give the whole; both are made here in the
 * browser from what is on the page, and nothing is sent anywhere.
 *
 * The outcome wanted can be changed: what is in its box is what gets
 * copied, and "Save" keeps it (encrypted) with the request.
 */
export function RegulatorSheet({
  id,
  refToken,
  regulator,
  sections,
  formUrl,
  outcomeMaxLength,
  lodged,
  serverToday,
}: RegulatorSheetProps) {
  const [saveState, saveAction, saving] = useActionState(saveOutcomeAction, initialState)
  const [lodgeState, lodgeAction, lodging] = useActionState(markLodgedAction, initialState)
  const today = useToday(serverToday)
  const hydrated = useHydrated()
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const stored = sections.find((section) => section.editable)?.text ?? ''
  const [outcome, setOutcome] = useState(stored)
  // When the stored outcome changes (it was saved, or emptied and so back to
  // the suggested wording), the box follows it.
  const [seen, setSeen] = useState(stored)
  if (stored !== seen) {
    setSeen(stored)
    setOutcome(stored)
  }
  const [dirty, setDirty] = useState(false)
  const [message, setMessage] = useState('')

  useUnsavedWarning(dirty && !saving)

  // What is on the page now: the outcome as typed, the rest as written.
  const shown = sections.map((section) => (section.editable ? { ...section, text: outcome } : section))

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(sheetText(shown))
      setMessage('Everything copied to the clipboard.')
    } catch {
      setMessage('Copying is not available in this browser. Download the text file instead, or select the text and copy it yourself.')
    }
  }

  const download = () => {
    try {
      const file = new Blob([sheetText(shown)], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(file)
      const saver = document.createElement('a')
      saver.href = url
      saver.download = `${regulator.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-complaint-${refToken.replace(/[^A-Za-z0-9-]/g, '')}.txt`
      saver.click()
      // The browser has taken the file by now; do not keep the text in memory under a URL.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setMessage('Saved as a text file.')
    } catch {
      setMessage('The file could not be made in this browser. Use “Copy everything” instead.')
    }
  }

  return (
    <div className="mt-6 max-w-2xl space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={copyAll}>
            <Copy aria-hidden="true" />
            Copy everything
          </Button>
          <Button type="button" variant="outline" onClick={download}>
            <Download aria-hidden="true" />
            Download as a text file
          </Button>
        </div>
        <p role="status" aria-live="polite" data-testid="sheet-message" className="text-muted-foreground text-sm empty:hidden">
          {message}
        </p>
      </div>

      <ol className="space-y-4">
        {shown.map((section) => (
          <li key={section.id} data-testid="regulator-section" data-section={section.id} className="rounded-lg border p-4 text-sm">
            <h2 className="font-semibold">{section.heading}</h2>
            {section.editable && !lodged ? (
              <form action={saveAction} method="post" className="mt-2" onSubmit={() => setDirty(false)}>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="today" value={today} />
                {/* Off until the page's scripts have loaded: the box is filled in by script. */}
                <ScriptFields label={section.heading} className="space-y-2">
                  <Label htmlFor="outcome" className="sr-only">
                    {section.heading}
                  </Label>
                  <textarea
                    id="outcome"
                    name="outcome"
                    rows={4}
                    maxLength={outcomeMaxLength}
                    data-testid="section-text"
                    className="border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
                    value={outcome}
                    onChange={(event) => {
                      setOutcome(event.target.value)
                      setDirty(true)
                      noteTyping()
                    }}
                  />
                  <p className="text-muted-foreground text-xs">
                    Change this to say what you want. What is in the box is what gets copied. Empty it and
                    save to go back to the wording this app suggests.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="submit" variant="outline" size="sm" disabled={saving || !hydrated}>
                      {saving ? 'Saving…' : 'Save the outcome'}
                    </Button>
                    <CopyValueButton value={outcome} what={section.heading} />
                    <span role="status" aria-live="polite" className="text-xs">
                      {!saving && !dirty && saveState.saved ? 'Saved.' : ''}
                    </span>
                    <span role="alert" aria-live="assertive" className="text-destructive text-xs">
                      {!saving && !dirty ? saveState.error : ''}
                    </span>
                  </div>
                  <PersonField answers={[saving ? null : saveState]} />
                </ScriptFields>
              </form>
            ) : (
              <>
                <p
                  data-testid="section-text"
                  className={`mt-2 break-words whitespace-pre-wrap ${section.instruction ? 'text-muted-foreground' : ''}`}
                >
                  {section.text}
                </p>
                {!section.instruction && (
                  <p className="mt-2">
                    <CopyValueButton value={section.text} what={section.heading} />
                  </p>
                )}
              </>
            )}
          </li>
        ))}
      </ol>

      <p className="text-sm">
        <a
          href={formUrl}
          target="_blank"
          rel="noreferrer noopener"
          data-testid="regulator-form-link"
          className="underline underline-offset-4"
        >
          Open the {regulator}’s online complaint form
        </a>{' '}
        <span className="text-muted-foreground">(opens the {regulator}’s site in a new tab)</span>
      </p>

      {!lodged && (
        <form action={lodgeAction} method="post">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="today" value={today} />
          <ScriptFields labelledBy="lodged-legend" className="rounded-xl border p-6">
            <legend id="lodged-legend" className="px-2 text-sm font-semibold">
              After you have lodged it
            </legend>
            <p className="text-muted-foreground text-sm">
              This app lodges nothing. Lodge the complaint yourself through the {regulator}’s form, then
              record the date here.
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <div className="space-y-2">
                <Label htmlFor="lodgedDate">Date lodged</Label>
                <Input
                  id="lodgedDate"
                  name="date"
                  type="date"
                  className="w-44"
                  value={pickedDate ?? today}
                  onChange={(event) => setPickedDate(event.target.value)}
                />
              </div>
              <Button type="submit" disabled={lodging || !hydrated}>
                {lodging ? 'Recording…' : `I’ve lodged it with the ${regulator}`}
              </Button>
            </div>
            <p role="alert" aria-live="assertive" className="text-destructive mt-3 min-h-5 text-sm">
              {!lodging ? lodgeState.error : ''}
            </p>
            <PersonField answers={[lodging ? null : lodgeState]} />
          </ScriptFields>
        </form>
      )}
    </div>
  )
}
