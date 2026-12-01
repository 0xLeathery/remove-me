'use client'

import { useFieldArray } from 'react-hook-form'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { PROFILE_LIMITS } from '@/lib/profile/types'
import { ListError, Row, type AnyForm } from './shared'

/** First, middle and last name. The form holds them under `name`. */
export function NameFields({ form }: { form: AnyForm }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <FormField
        control={form.control}
        name="name.firstName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>First name</FormLabel>
            <FormControl>
              <Input autoComplete="off" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="name.middleName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Middle name</FormLabel>
            <FormControl>
              <Input autoComplete="off" {...field} />
            </FormControl>
            <FormDescription>Optional</FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="name.lastName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Last name</FormLabel>
            <FormControl>
              <Input autoComplete="off" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  )
}

/** Names the person used before. The form holds them under `formerNames`. */
export function FormerNamesEditor({ form }: { form: AnyForm }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'formerNames', keyName: 'key' })
  const limit = PROFILE_LIMITS.formerNames

  return (
    <div className="space-y-4">
      {fields.length === 0 && <p className="text-muted-foreground text-sm">No former names.</p>}
      {fields.map((field, index) => (
        <Row key={field.key} legend={`Former name ${index + 1}`} onRemove={() => remove(index)}>
          <FormField
            control={form.control}
            name={`formerNames.${index}.name`}
            render={({ field: input }) => (
              <FormItem>
                <FormLabel>Full name</FormLabel>
                <FormControl>
                  <Input autoComplete="off" {...input} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Row>
      ))}
      <ListError form={form} name="formerNames" />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => append({ name: '' })}
        disabled={fields.length >= limit}
      >
        <Plus aria-hidden="true" />
        Add a former name ({fields.length} of {limit})
      </Button>
    </div>
  )
}
