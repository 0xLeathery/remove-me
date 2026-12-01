'use client'

import { useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Plus, Phone as PhoneIcon } from 'lucide-react'
import { ProfileCard } from './ProfileCard'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { PhoneField } from '@/components/forms/fields/PhoneField'
import { phoneSchema } from '@/lib/validation/schemas'
import type { Phone, SaveResult } from '@/types/profile'

const phonesFormSchema = z.object({
  phones: z.array(phoneSchema).max(3, 'Maximum 3 phone numbers'),
})

type PhonesFormData = z.infer<typeof phonesFormSchema>

const PHONE_TYPES: Record<string, string> = {
  mobile: 'Mobile',
  home: 'Home',
  work: 'Work',
}

interface PhonesCardProps {
  phones: Phone[]
  /** Stores the edited list. Supplied by the page that owns the data. */
  save: (phones: Phone[]) => Promise<SaveResult>
  onUpdate: () => void
}

/**
 * Card component for displaying and editing phone numbers.
 */
export function PhonesCard({ phones, save, onUpdate }: PhonesCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const form = useForm<PhonesFormData>({
    resolver: zodResolver(phonesFormSchema),
    defaultValues: {
      phones: phones.length > 0 ? phones : [
        { number: '', type: 'mobile' },
      ],
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'phones',
  })

  const handleEdit = () => {
    form.reset({
      phones: phones.length > 0 ? phones : [
        { number: '', type: 'mobile' },
      ],
    })
    setIsEditing(true)
  }

  const handleCancel = () => {
    form.reset({ phones })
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
      const result = await save(data.phones as Phone[])

      if (result.success) {
        toast.success('Phone numbers updated successfully')
        setIsEditing(false)
        onUpdate()
      } else {
        toast.error(result.error || 'Failed to update phone numbers')
      }
    } catch (error) {
      console.error('Save error:', error)
      toast.error('An error occurred while saving')
    } finally {
      setIsSaving(false)
    }
  }

  const handleAddPhone = () => {
    if (fields.length < 3) {
      append({ number: '', type: 'mobile' })
    }
  }

  const formatPhone = (number: string): string => {
    // Format as (XXX) XXX-XXXX if 10 digits
    const cleaned = number.replace(/\D/g, '')
    if (cleaned.length === 10) {
      return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(6)}`
    }
    if (cleaned.length === 11 && cleaned.startsWith('1')) {
      return `+1 (${cleaned.slice(1, 4)}) ${cleaned.slice(4, 7)}-${cleaned.slice(7)}`
    }
    return number
  }

  return (
    <ProfileCard
      title="Phone Numbers"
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
              <PhoneField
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
                onClick={handleAddPhone}
                className="w-full"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Phone ({fields.length}/3)
              </Button>
            )}
          </div>
        </Form>
      ) : phones.length > 0 ? (
        <div className="space-y-3">
          {phones.map((phone, index) => (
            <div key={phone.id || index} className="flex items-center gap-3">
              <PhoneIcon className="h-5 w-5 text-muted-foreground flex-shrink-0" />
              <div>
                <p className="font-medium">{formatPhone(phone.number)}</p>
                <p className="text-sm text-muted-foreground">
                  {PHONE_TYPES[phone.type] || phone.type}
                </p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No phone numbers added</p>
      )}
    </ProfileCard>
  )
}
