'use client'

import { useFieldArray } from 'react-hook-form'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import type { EmailEntry } from '@/lib/profile/entries'
import { PROFILE_LIMITS } from '@/lib/profile/types'
import { ListError, Row, type AnyForm } from './shared'

/**
 * The list of email addresses, one of which is the contact mailbox: the
 * address brokers are asked to reply to. The form holds them under `emails`.
 */
export function EmailsEditor({ form }: { form: AnyForm }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'emails', keyName: 'key' })
  const limit = PROFILE_LIMITS.emails
  const emails = (form.watch('emails') ?? []) as EmailEntry[]

  const chooseContact = (chosen: number) => {
    emails.forEach((_, index) => {
      form.setValue(`emails.${index}.isContact`, index === chosen, { shouldDirty: true })
    })
    form.clearErrors('emails')
  }

  const removeRow = (index: number) => {
    const wasContact = emails[index]?.isContact
    remove(index)
    // The list must keep one contact mailbox: pass it to the first address left.
    if (wasContact && emails.length > 1) {
      form.setValue('emails.0.isContact', true, { shouldDirty: true })
    }
  }

  return (
    <div className="space-y-4">
      {fields.map((field, index) => (
        <Row
          key={field.key}
          legend={`Email ${index + 1}`}
          onRemove={fields.length > 1 ? () => removeRow(index) : undefined}
        >
          <FormField
            control={form.control}
            name={`emails.${index}.address`}
            render={({ field: input }) => (
              <FormItem>
                <FormLabel>Email address</FormLabel>
                <FormControl>
                  <Input type="email" autoComplete="off" {...input} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="contact-mailbox"
              className="size-4"
              checked={emails[index]?.isContact ?? false}
              onChange={() => chooseContact(index)}
            />
            Brokers reply to this address
          </label>
        </Row>
      ))}
      <ListError form={form} name="emails" />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => append({ address: '', isContact: fields.length === 0 })}
        disabled={fields.length >= limit}
      >
        <Plus aria-hidden="true" />
        Add an email address ({fields.length} of {limit})
      </Button>
    </div>
  )
}
