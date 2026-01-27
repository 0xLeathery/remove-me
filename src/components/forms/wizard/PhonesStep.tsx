'use client'

import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Plus } from 'lucide-react'
import { useWizardStore } from '@/stores/wizard-store'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { PhoneField } from '@/components/forms/fields/PhoneField'
import { phoneSchema } from '@/lib/validation/schemas'

const phonesFormSchema = z.object({
  phones: z.array(phoneSchema).max(3, 'Maximum 3 phone numbers'),
})

type PhonesFormValues = z.infer<typeof phonesFormSchema>

const emptyPhone = {
  number: '',
  type: 'mobile' as const,
}

export function PhonesStep() {
  const { data, updateData, setStep } = useWizardStore()

  const form = useForm<PhonesFormValues>({
    resolver: zodResolver(phonesFormSchema),
    defaultValues: {
      phones: data.phones?.length ? data.phones : [emptyPhone],
    },
    mode: 'onBlur',
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'phones',
  })

  const onSubmit = (values: PhonesFormValues) => {
    updateData({ phones: values.phones })
    setStep(4)
  }

  const handleBack = () => {
    // Save current state before going back
    const phones = form.getValues('phones')
    updateData({ phones })
    setStep(2)
  }

  const canAddMore = fields.length < 3

  return (
    <Card>
      <CardHeader>
        <CardTitle>Phone Numbers</CardTitle>
        <CardDescription>
          Add your phone numbers. Include any numbers that might be associated with your data broker records.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {fields.length} of 3 phone numbers
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => append(emptyPhone)}
                disabled={!canAddMore}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Phone
              </Button>
            </div>

            <div className="space-y-4">
              {fields.map((field, index) => (
                <PhoneField
                  key={field.id}
                  index={index}
                  form={form}
                  onRemove={() => remove(index)}
                  canRemove={fields.length > 1}
                />
              ))}
            </div>

            <div className="flex justify-between pt-4">
              <Button type="button" variant="outline" onClick={handleBack}>
                Back
              </Button>
              <Button type="submit">Next</Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}
