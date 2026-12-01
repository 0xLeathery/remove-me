'use client'

import { letterText } from '@/lib/requests/letter-text'
import { CopyLetterButton } from './copy-letter-button'

/** A letter that has been sent: shown as it went out, and no longer editable. */
export function SentLetter({ subject, body }: { subject: string; body: string }) {
  return (
    <div className="mt-6 space-y-4">
      <div>
        <p className="text-muted-foreground text-xs tracking-wide uppercase">Subject</p>
        <p className="mt-1 font-medium">{subject}</p>
      </div>
      <pre
        data-testid="sent-letter-body"
        className="bg-muted rounded-lg border p-4 font-mono text-sm leading-relaxed whitespace-pre-wrap"
      >
        {body}
      </pre>
      <CopyLetterButton getText={() => letterText(subject, body)} />
    </div>
  )
}
