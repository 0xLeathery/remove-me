'use client'

import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Plus } from 'lucide-react'
import { useWizardStore } from '@/stores/wizard-store'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { AddressField } from '@/components/forms/fields/AddressField'
import { addressSchema } from '@/lib/validation/schemas'

const addressesFormSchema = z.object({
  addresses: z.array(addressSchema).max(5, 'Maximum 5 addresses'),
})

type AddressesFormValues = z.infer<typeof addressesFormSchema>

const emptyAddress = {
  street1: '',
  street2: '',
  city: '',
  state: '',
  zip: '',
  label: 'home' as const,
  isValidated: false,
}

export function AddressesStep() {
  const { data, updateData, setStep } = useWizardStore()

  const form = useForm<AddressesFormValues>({
    resolver: zodResolver(addressesFormSchema),
    defaultValues: {
      addresses: data.addresses?.length ? data.addresses : [emptyAddress],
    },
    mode: 'onBlur',
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'addresses',
  })

  const onSubmit = (values: AddressesFormValues) => {
    updateData({ addresses: values.addresses })
    setStep(3)
  }

  const handleBack = () => {
    // Save current state before going back
    const addresses = form.getValues('addresses')
    updateData({ addresses })
    setStep(1)
  }

  const canAddMore = fields.length < 5

  return (
    <Card>
      <CardHeader>
        <CardTitle>Addresses</CardTitle>
        <CardDescription>
          Add your current and previous addresses. Data brokers often have records at multiple addresses.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {fields.length} of 5 addresses
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => append(emptyAddress)}
                disabled={!canAddMore}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Address
              </Button>
            </div>

            <div className="space-y-4">
              {fields.map((field, index) => (
                <AddressField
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
