'use client'

import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Puts the letter on the clipboard. `getText` is read at the moment of the
 * click, so it copies what is on screen. Nothing is stored by this button.
 */
export function CopyLetterButton({ getText }: { getText: () => string }) {
  const [message, setMessage] = useState('')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(getText())
      setMessage('Copied to the clipboard.')
    } catch {
      setMessage('Copying is not available in this browser. Select the letter and copy it yourself.')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" onClick={copy}>
        <Copy aria-hidden="true" />
        Copy letter
      </Button>
      <p role="status" aria-live="polite" className="text-muted-foreground text-sm">
        {message}
      </p>
    </div>
  )
}
