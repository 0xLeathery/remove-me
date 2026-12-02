'use client'

import { useRef, useState, type MouseEvent } from 'react'
import { Download, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { letterText } from '@/lib/requests/letter-text'
import { buildEml, emlFileName, mailtoLink } from '@/lib/requests/mail'

interface MailActionsProps {
  /** The broker's address, from the request. */
  to: string
  /** The request's reference code, used to name the file. */
  refToken: string
  subject: string
  body: string
  /** What the letter is, for the name of the file. Default: a request. */
  what?: 'request' | 'complaint'
}

/**
 * Two ways to move a letter into the person's own mail app. Both are made
 * here in the browser from the subject and body on screen; the server is
 * not involved and nothing is sent.
 *
 * - "Open in mail app" is a `mailto:` link, followed only when the person
 *   presses it. It always carries the broker's address. It is the one place
 *   the letter itself can leave the page as part of an address, and it does
 *   so only while the whole link is short enough to arrive whole
 *   (`MAILTO_MAX_LENGTH`): mail apps cut longer links short without
 *   warning. A longer letter, which is every letter as written, is copied
 *   to the clipboard instead and the mail app is opened with the address
 *   and subject, for the person to paste the letter in. When the subject
 *   alone would make the link too long, the link carries the address only
 *   and the subject is copied with the letter. If the copy fails the mail
 *   app is not opened: an empty message with no letter to paste would be a
 *   dead end.
 * - "Download .eml" saves an unsent message that mail apps open as a draft.
 */
export function MailActions({ to, refToken, subject, body, what = 'request' }: MailActionsProps) {
  const [message, setMessage] = useState('')
  const link = mailtoLink(to, subject, body)
  const anchor = useRef<HTMLAnchorElement>(null)
  /** Set for the one press this component makes itself, once the letter is on the clipboard. */
  const copied = useRef(false)

  const download = () => {
    try {
      const file = new Blob([buildEml({ to, subject, body })], { type: 'message/rfc822' })
      const url = URL.createObjectURL(file)
      const saver = document.createElement('a')
      saver.href = url
      saver.download = emlFileName(refToken, what)
      saver.click()
      // The browser has taken the file by now; do not keep the letter in memory under a URL.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setMessage('Saved. Open the file in your mail app, check it, and send it from there.')
    } catch {
      setMessage('The file could not be made in this browser. Use “Copy letter” instead.')
    }
  }

  const openMailApp = async (event: MouseEvent<HTMLAnchorElement>) => {
    // A letter that fits travels in the link: an ordinary link, nothing to do.
    if (!link || link.carriesBody) return
    // The press made below, after the copy: let the browser follow the link.
    if (copied.current) {
      copied.current = false
      return
    }

    event.preventDefault()
    try {
      // The body only when the subject is already in the link.
      await navigator.clipboard.writeText(link.carriesSubject ? body : letterText(subject, body))
    } catch {
      setMessage(
        'The letter could not be copied in this browser, so your mail app was not opened. Use “Copy letter” or “Download .eml” instead.'
      )
      return
    }
    setMessage(
      link.carriesSubject
        ? 'Letter copied. Paste it into the message your mail app opens, check it, and send it from there.'
        : 'Subject and letter copied. Paste them into the message your mail app opens, move the subject to its own line, check it, and send it from there.'
    )
    copied.current = true
    anchor.current?.click()
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {link ? (
          <Button asChild variant="outline">
            <a
              ref={anchor}
              href={link.href}
              onClick={openMailApp}
              data-testid="mailto-link"
              aria-describedby={link.carriesBody ? undefined : 'mailto-copies'}
            >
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
      {link && !link.carriesBody && (
        <p id="mailto-copies" data-testid="mailto-copies" className="text-muted-foreground text-sm">
          {link.carriesSubject
            ? 'This letter is too long to pass to your mail app, so it will be copied: paste it into the message.'
            : 'The subject and the letter are too long to pass to your mail app, so both will be copied: paste them into the message.'}
        </p>
      )}
      {!link && (
        <p id="mailto-unavailable" data-testid="mailto-unavailable" className="text-muted-foreground text-sm">
          The broker’s address cannot be put into a link. Use “Copy letter” or “Download .eml”
          instead.
        </p>
      )}
      <p role="status" aria-live="polite" data-testid="mail-message" className="text-muted-foreground text-sm empty:hidden">
        {message}
      </p>
      <p className="text-muted-foreground text-sm">
        Neither button sends anything. Each puts the letter into your own mail app, as a message
        from you that you check and send yourself.
      </p>
    </div>
  )
}
