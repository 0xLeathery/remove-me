'use client'

import type { ReactNode } from 'react'
import { useHydrated } from '@/lib/use-hydrated'
import { cn } from '@/lib/utils'

type Named =
  /** The group's name, for a group with no visible heading of its own. */
  | { label: string; labelledBy?: undefined }
  /** The `id` of the element that names the group: its `<legend>`, or a heading. */
  | { labelledBy: string; label?: undefined }

type ScriptFieldsProps = Named & {
  className?: string
  children: ReactNode
}

/**
 * The boxes and buttons of a form that only the page's scripts fill in and
 * handle, kept off until those scripts have loaded.
 *
 * Such a box is in the server's HTML before the script that owns it runs.
 * What is typed into it in that moment is unknown to the script, which
 * then writes its own value back over the entry: the typing is lost (the
 * wizard lost a first name that way, and the letter editor a sentence). A
 * disabled `<fieldset>` takes no typing and no press, on every box and
 * button inside it, so nothing can be entered until it can be kept.
 *
 * **Every form with a box whose value a script holds** (`value={...}` or
 * `checked={...}` with an `onChange`, or a react-hook-form field) puts its
 * boxes and its buttons inside one of these. A form whose boxes the
 * browser itself holds (the passphrase forms) does not need it. A form
 * drawn by the script (a later step of the wizard, a profile card being
 * edited) is on from the start, because by then the scripts are there.
 *
 * - The group has an accessible name: `label`, or `labelledBy` pointing at
 *   its own `<legend>` or heading.
 * - With JavaScript off the group stays off for good, and says why.
 *
 * It renders a `<fieldset>`: give it the classes the form's own fieldset
 * would have had, or none for an invisible wrapper.
 */
export function ScriptFields({ label, labelledBy, className, children }: ScriptFieldsProps) {
  const hydrated = useHydrated()

  return (
    <fieldset
      disabled={!hydrated}
      aria-label={label}
      aria-labelledby={labelledBy}
      data-script-fields={hydrated ? 'ready' : 'waiting'}
      className={cn('min-w-0', className)}
    >
      <noscript>
        <p
          role="note"
          data-testid="needs-javascript"
          className="mb-4 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
        >
          <strong>This app needs JavaScript.</strong> The boxes and buttons here stay off without it:
          the page’s own scripts fill them in and send what you enter. Turn JavaScript on for this
          address, then reload the page.
        </p>
      </noscript>
      {children}
    </fieldset>
  )
}
