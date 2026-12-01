'use client'

import type { UseFormReturn } from 'react-hook-form'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * The field groups below are shared by forms of different shapes (a wizard
 * step holding `{ name, formerNames }`, a card holding `{ addresses }`...).
 * Each group documents the keys it needs; the form type is left open.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
export type AnyForm = UseFormReturn<any>

/** A native select styled like the text inputs. */
export const selectClass =
  'border-input focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive h-9 w-full rounded-md border bg-transparent px-3 py-1 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm'

/** One row of a list (an address, a phone number...), with its own heading and a remove button. */
export function Row({
  legend,
  onRemove,
  children,
}: {
  legend: string
  /** Leave out when the row cannot be removed. */
  onRemove?: () => void
  children: React.ReactNode
}) {
  return (
    <fieldset className="relative space-y-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute top-0 right-2"
          onClick={onRemove}
          aria-label={`Remove ${legend.toLowerCase()}`}
        >
          <X aria-hidden="true" />
        </Button>
      )}
      {children}
    </fieldset>
  )
}

/** The message for a list as a whole (too many rows, no contact mailbox chosen). */
export function ListError({ form, name }: { form: AnyForm; name: string }) {
  const error = form.formState.errors[name] as { message?: string; root?: { message?: string } } | undefined
  const message = error?.root?.message ?? error?.message
  return (
    <p role="alert" aria-live="assertive" className="text-destructive text-sm empty:hidden">
      {message}
    </p>
  )
}
