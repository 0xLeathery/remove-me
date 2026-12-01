'use client'

import { useFieldArray } from 'react-hook-form'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { PROFILE_LIMITS } from '@/lib/profile/types'
import { ListError, Row, type AnyForm } from './shared'

/** The list of phone numbers. The form holds them under `phones`. */
export function PhonesEditor({ form }: { form: AnyForm }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'phones', keyName: 'key' })
  const limit = PROFILE_LIMITS.phones

  return (
    <div className="space-y-4">
      {fields.length === 0 && <p className="text-muted-foreground text-sm">No phone numbers.</p>}
      {fields.map((field, index) => (
        <Row key={field.key} legend={`Phone ${index + 1}`} onRemove={() => remove(index)}>
          <FormField
            control={form.control}
            name={`phones.${index}.number`}
            render={({ field: input }) => (
              <FormItem>
                <FormLabel>Phone number</FormLabel>
                <FormControl>
                  <Input type="tel" autoComplete="off" {...input} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Row>
      ))}
      <ListError form={form} name="phones" />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => append({ number: '' })}
        disabled={fields.length >= limit}
      >
        <Plus aria-hidden="true" />
        Add a phone number ({fields.length} of {limit})
      </Button>
    </div>
  )
}
