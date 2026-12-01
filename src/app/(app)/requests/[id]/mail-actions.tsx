'use client'

import { useState } from 'react'
import { Download, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MAILTO_MAX_LENGTH, buildEml, emlFileName, mailtoHref } from '@/lib/requests/mail'

interface MailActionsProps {
  /** The broker's address, from the request. */
  to: string
  /** The request's reference code, used to name the file. */
  refToken: string
  subject: string
  body: string
}

/**
 * Two ways to move a letter into the person's own mail app. Both are made
 * here in the browser from the subject and body on screen; the server is
 * not involved and nothing is sent.
 *
 * - "Open in mail app" is a `mailto:` link. It is the one place the letter
 *   leaves the page as part of an address, and only when the person clicks
 *   it. Long links are cut short by mail apps without warning, so beyond
 *   `MAILTO_MAX_LENGTH` characters the link is not offered at all.
 * - "Download .eml" saves an unsent message that mail apps open as a draft.
 */
export function MailActions({ to, refToken, subject, body }: MailActionsProps) {
  const [message, setMessage] = useState('')
  const href = mailtoHref(to, subject, body)

  const download = () => {
    try {
      const file = new Blob([buildEml({ to, subject, body })], { type: 'message/rfc822' })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = emlFileName(refToken)
      link.click()
      // The browser has taken the file by now; do not keep the letter in memory under a URL.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setMessage('Saved. Open the file in your mail app, check it, and send it from there.')
    } catch {
      setMessage('The file could not be made in this browser. Use “Copy letter” instead.')
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {href ? (
          <Button asChild variant="outline">
            <a href={href} data-testid="mailto-link">
              <Mail aria-hidden="true" />
              Open in mail app
            </a>
          </Button>
        ) : (
          <Button type="button" variant="outline" disabled aria-describedby="mailto-unavailable">
            <Mail aria-hidden="true" />
            Open in mail app
          </Button>
        )}
        <Button type="button" variant="outline" onClick={download}>
          <Download aria-hidden="true" />
          Download .eml
        </Button>
      </div>
      {!href && (
        <p id="mailto-unavailable" data-testid="mailto-unavailable" className="text-muted-foreground text-sm">
          This letter is too long to hand to a mail app as a link (the limit is{' '}
          {MAILTO_MAX_LENGTH.toLocaleString('en-AU')} characters once encoded, and mail apps cut
          longer links short). Use “Copy letter” or “Download .eml” instead.
        </p>
      )}
      <p role="status" aria-live="polite" className="text-muted-foreground text-sm empty:hidden">
        {message}
      </p>
      <p className="text-muted-foreground text-sm">
        Neither button sends anything. Each puts the letter into your own mail app, as a message
        from you that you check and send yourself.
      </p>
    </div>
  )
}
