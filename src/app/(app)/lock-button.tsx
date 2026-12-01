'use client'

import { useTransition } from 'react'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { hasUnsavedWork, noteDocumentLeaving } from '@/components/vault/browser-state'
import { lockAction } from './actions'

export function LockButton() {
  const [pending, startTransition] = useTransition()

  const handleLock = () => {
    // Locking throws away what has been typed and not saved: ask first.
    if (hasUnsavedWork() && !window.confirm('You have entries that are not saved. Lock and lose them?')) {
      return
    }
    startTransition(async () => {
      try {
        await lockAction()
      } finally {
        // Agreed above, or nothing to lose: no second prompt from the browser.
        noteDocumentLeaving()
        // A full page load, so nothing rendered while unlocked stays in the
        // browser's memory or in the router's cache. If the action failed,
        // the unlock page shows the real state.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full page load, see above
        window.location.assign('/unlock')
      }
    })
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={handleLock} disabled={pending}>
      <Lock aria-hidden="true" />
      Lock
    </Button>
  )
}
