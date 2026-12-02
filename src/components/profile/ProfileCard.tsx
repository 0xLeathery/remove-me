'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useForm, type DefaultValues, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form'
import { Loader2, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import type { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { noteTyping } from '@/components/vault/activity'
import { useUnsavedWarning } from '@/components/vault/unsaved-warning'
import { entriesResolver } from '@/lib/profile/resolver'
import type { SaveResult } from '@/lib/profile/types'
import { PersonChangedReload, usePersonMark } from './person-mark'

interface ProfileCardProps<Values extends FieldValues> {
  title: string
  description?: string
  /** What is stored now, as the form holds it. Wrapped in one key, for example `{ addresses: [...] }`. */
  values: Values
  /** Checks the form in the browser. The server action checks again. */
  schema: z.ZodType<unknown, Values>
  /**
   * Stores the section, for the person this page was rendered for: `mark`
   * is the page's person mark, which the server action must be given.
   * Field errors come back keyed relative to the section's value.
   */
  save: (values: Values, mark: string) => Promise<SaveResult>
  /** The key the section's value sits under in `values`, for example `addresses`. */
  section: Extract<keyof Values, string>
  /** The stored values, read-only. */
  view: React.ReactNode
  /** The fields, given the card's form. */
  edit: (form: UseFormReturn<Values>) => React.ReactNode
}

/**
 * One section of the profile: shown read-only with an Edit button, or as a
 * form with Save and Cancel. Saving goes through the section's server
 * action; the page then reads the stored values again.
 *
 * The card holds what was typed for the person the page showed when it was
 * opened. Its save carries that page's person mark, so the server stores
 * nothing once the session works on someone else; and the layout starts
 * every page afresh on a switch, so an open card does not outlive one.
 *
 * Nothing is logged here: a failure shows a message, never the entries.
 */
export function ProfileCard<Values extends FieldValues>({
  title,
  description,
  values,
  schema,
  save,
  section,
  view,
  edit,
}: ProfileCardProps<Values>) {
  const router = useRouter()
  const headingId = useId()
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, startTransition] = useTransition()
  const [problem, setProblem] = useState<string>()
  const mark = usePersonMark()

  const form = useForm<Values>({
    resolver: entriesResolver(schema),
    defaultValues: values as DefaultValues<Values>,
  })

  useUnsavedWarning(isEditing && form.formState.isDirty)

  const startEditing = () => {
    form.reset(values)
    setProblem(undefined)
    setIsEditing(true)
  }

  const cancel = () => {
    form.reset(values)
    setProblem(undefined)
    setIsEditing(false)
  }

  const submit = form.handleSubmit(() => {
    setProblem(undefined)
    startTransition(async () => {
      let result: SaveResult
      try {
        result = await save(form.getValues(), mark)
      } catch {
        // The entries are personal: say that it failed, and nothing more.
        result = { ok: false, error: 'Could not save. Check that the vault is unlocked and try again.' }
      }

      if (result.ok) {
        // Not dirty any more: the "unsaved entries" prompt stands down.
        form.reset(form.getValues())
        setIsEditing(false)
        toast.success(`${title} saved`)
        router.refresh()
        return
      }

      for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
        const name = (path === '' ? section : `${section}.${path}`) as Path<Values>
        form.setError(name, { type: 'server', message })
      }
      setProblem(result.error)
    })
  })

  return (
    <Card role="region" aria-labelledby={headingId}>
      <CardHeader>
        <CardTitle>
          <h2 id={headingId}>{title}</h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {!isEditing && (
          <CardAction>
            <Button type="button" variant="ghost" size="sm" onClick={startEditing}>
              <Pencil aria-hidden="true" />
              Edit<span className="sr-only"> {title.toLowerCase()}</span>
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {isEditing ? (
          <Form {...form}>
            <form noValidate method="post" onSubmit={submit} onChange={noteTyping} className="space-y-4">
              {edit(form)}
              <p role="alert" aria-live="assertive" className="text-destructive text-sm empty:hidden">
                {problem}
              </p>
              <PersonChangedReload answers={[{ error: problem }]} />
              <div className="flex gap-2 border-t pt-4">
                <Button type="submit" disabled={isSaving}>
                  {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />}
                  Save<span className="sr-only"> {title.toLowerCase()}</span>
                </Button>
                <Button type="button" variant="outline" onClick={cancel} disabled={isSaving}>
                  Cancel
                </Button>
              </div>
            </form>
          </Form>
        ) : (
          view
        )}
      </CardContent>
    </Card>
  )
}
