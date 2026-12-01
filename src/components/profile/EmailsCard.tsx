'use client'

import { useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Plus, Mail } from 'lucide-react'
import { ProfileCard } from './ProfileCard'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { EmailField } from '@/components/forms/fields/EmailField'
import { emailSchema } from '@/lib/validation/schemas'
import type { Email, SaveResult } from '@/types/profile'

const emailsFormSchema = z.object({
  emails: z.array(emailSchema).max(3, 'Maximum 3 email addresses'),
})

type EmailsFormData = z.infer<typeof emailsFormSchema>

const EMAIL_TYPES: Record<string, string> = {
  personal: 'Personal',
  work: 'Work',
  old: 'Old/Previous',
}

interface EmailsCardProps {
  emails: Email[]
  /** Stores the edited list. Supplied by the page that owns the data. */
  save: (emails: Email[]) => Promise<SaveResult>
  onUpdate: () => void
}

/**
 * Card component for displaying and editing email addresses.
 */
export function EmailsCard({ emails, save, onUpdate }: EmailsCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const form = useForm<EmailsFormData>({
    resolver: zodResolver(emailsFormSchema),
    defaultValues: {
      emails: emails.length > 0 ? emails : [
        { address: '', type: 'personal' },
      ],
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'emails',
  })

  const handleEdit = () => {
    form.reset({
      emails: emails.length > 0 ? emails : [
        { address: '', type: 'personal' },
      ],
    })
    setIsEditing(true)
  }

  const handleCancel = () => {
    form.reset({ emails })
    setIsEditing(false)
  }

  const handleSave = async () => {
    const isValid = await form.trigger()
    if (!isValid) {
      toast.error('Please fix validation errors')
      return
    }

    setIsSaving(true)
    try {
      const data = form.getValues()
      const result = await save(data.emails as Email[])

      if (result.success) {
        toast.success('Email addresses updated successfully')
        setIsEditing(false)
        onUpdate()
      } else {
        toast.error(result.error || 'Failed to update email addresses')
      }
    } catch (error) {
      console.error('Save error:', error)
      toast.error('An error occurred while saving')
    } finally {
      setIsSaving(false)
    }
  }

  const handleAddEmail = () => {
    if (fields.length < 3) {
      append({ address: '', type: 'personal' })
    }
  }

  return (
    <ProfileCard
      title="Email Addresses"
      isEditing={isEditing}
      onEdit={handleEdit}
      onCancel={handleCancel}
      onSave={handleSave}
      isSaving={isSaving}
    >
      {isEditing ? (
        <Form {...form}>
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

            {fields.length < 3 && (
              <Button
                type="button"
                variant="outline"
                onClick={handleAddEmail}
                className="w-full"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Email ({fields.length}/3)
              </Button>
            )}
          </div>
        </Form>
      ) : emails.length > 0 ? (
        <div className="space-y-3">
          {emails.map((email, index) => (
            <div key={email.id || index} className="flex items-center gap-3">
              <Mail className="h-5 w-5 text-muted-foreground flex-shrink-0" />
              <div>
                <p className="font-medium">{email.address}</p>
                <p className="text-sm text-muted-foreground">
                  {EMAIL_TYPES[email.type] || email.type}
                </p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No email addresses added</p>
      )}
    </ProfileCard>
  )
}
