'use client'

import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Puts one value on the clipboard, for pasting into a broker's form.
 * Nothing is stored by this button.
 *
 * @param what names the value for screen readers: "Copy First Name"
 */
export function CopyValueButton({ value, what }: { value: string; what: string }) {
  const [message, setMessage] = useState('')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setMessage('Copied.')
    } catch {
      setMessage('Copying is not available in this browser. Select the text and copy it yourself.')
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={copy} aria-label={`Copy ${what}`}>
        <Copy aria-hidden="true" />
        Copy
      </Button>
      <span role="status" aria-live="polite" className="text-muted-foreground text-xs">
        {message}
      </span>
    </span>
  )
}
