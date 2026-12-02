'use client'

import { Button } from '@/components/ui/button'
import { noteDocumentLeaving } from '@/components/vault/browser-state'

/**
 * Shown when a save, or "I've sent it", was refused because the request
 * changed somewhere else (another tab or window) after this page read it:
 * what is on this page is older than what is stored, and nothing of it was
 * written. Says so, and offers to load the page again.
 *
 * The message itself comes from the server action (`CHANGED_ELSEWHERE`).
 * Reloading drops what was typed here, which the message has just said;
 * the person presses the button knowing it, so the "unsaved entries"
 * prompt is not put in the way a second time.
 */
export function ChangedElsewhere({ message }: { message: string }) {
  return (
    <div
      role="alert"
      data-testid="changed-elsewhere"
      className="max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
    >
      <p>{message}</p>
      <Button
        type="button"
        variant="outline"
        className="mt-3"
        onClick={() => {
          noteDocumentLeaving()
          window.location.reload()
        }}
      >
        Reload the page
      </Button>
    </div>
  )
}
