'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { confirmRecoveryKeyAction } from '@/app/setup/actions'
import { Button } from '@/components/ui/button'

/**
 * Shown on every screen behind the vault while nobody has confirmed that
 * the current recovery key was saved: the setup page was left at that step,
 * or a new key was made in Settings and that step was left. It stays after
 * a lock or a restart, because the vault itself records it, and goes when
 * the person confirms the key or replaces it and confirms the new one.
 */
export function RecoveryKeyWarning() {
  const router = useRouter()
  const [working, startTransition] = useTransition()
  const [problem, setProblem] = useState<string>()

  const confirm = () => {
    startTransition(async () => {
      const result = await confirmRecoveryKeyAction()
      if (result.ok) router.refresh()
      else setProblem(result.error)
    })
  }

  return (
    <div
      role="note"
      data-testid="recovery-key-warning"
      className="border-b border-yellow-300 bg-yellow-50 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
    >
      <div className="container mx-auto px-4 py-3">
        <p>
          <strong>Your recovery key was not saved.</strong> It was shown once, and nobody confirmed
          that it was written down. It cannot be shown again. Your passphrase still opens this
          vault, but if you forget it there will be no other way in.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button asChild size="sm" variant="outline">
            <Link href="/settings#recovery-key" prefetch={false}>
              Make a new recovery key
            </Link>
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={working} onClick={confirm}>
            I did save it
          </Button>
          <span role="alert" aria-live="assertive" className="text-destructive">
            {problem}
          </span>
        </div>
      </div>
    </div>
  )
}
