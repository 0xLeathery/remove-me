'use client'

import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Plus } from 'lucide-react'
import { useWizardStore } from '@/stores/wizard-store'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { EmailField } from '@/components/forms/fields/EmailField'
import { emailSchema } from '@/lib/validation/schemas'

const emailsFormSchema = z.object({
  emails: z.array(emailSchema).max(3, 'Maximum 3 email addresses'),
})

type EmailsFormValues = z.infer<typeof emailsFormSchema>

const emptyEmail = {
  address: '',
  type: 'personal' as const,
}

export function EmailsStep() {
  const { data, updateData, setStep } = useWizardStore()

  const form = useForm<EmailsFormValues>({
    resolver: zodResolver(emailsFormSchema),
    defaultValues: {
      emails: data.emails?.length ? data.emails : [emptyEmail],
    },
    mode: 'onBlur',
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'emails',
  })

  const onSubmit = (values: EmailsFormValues) => {
    updateData({ emails: values.emails })
    setStep(5)
  }

  const handleBack = () => {
    // Save current state before going back
    const emails = form.getValues('emails')
    updateData({ emails })
    setStep(3)
  }

  const canAddMore = fields.length < 3

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email Addresses</CardTitle>
        <CardDescription>
          Add your email addresses. Include any emails that data brokers might have on file.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {fields.length} of 3 email addresses
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => append(emptyEmail)}
                disabled={!canAddMore}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Email
              </Button>
            </div>

            <div className="space-y-4">
              {fields.map((field, index) => (
                <EmailField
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
