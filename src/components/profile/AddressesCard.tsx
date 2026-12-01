'use client'

import { useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Plus, MapPin } from 'lucide-react'
import { ProfileCard } from './ProfileCard'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { AddressField } from '@/components/forms/fields/AddressField'
import { addressSchema } from '@/lib/validation/schemas'
import type { Address, SaveResult } from '@/types/profile'

const addressesFormSchema = z.object({
  addresses: z.array(addressSchema).max(5, 'Maximum 5 addresses'),
})

type AddressesFormData = z.infer<typeof addressesFormSchema>

const ADDRESS_LABELS: Record<string, string> = {
  home: 'Home',
  work: 'Work',
  previous: 'Previous',
  other: 'Other',
}

interface AddressesCardProps {
  addresses: Address[]
  /** Stores the edited list. Supplied by the page that owns the data. */
  save: (addresses: Address[]) => Promise<SaveResult>
  onUpdate: () => void
}

/**
 * Card component for displaying and editing addresses.
 */
export function AddressesCard({ addresses, save, onUpdate }: AddressesCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const form = useForm<AddressesFormData>({
    resolver: zodResolver(addressesFormSchema),
    defaultValues: {
      addresses: addresses.length > 0 ? addresses : [
        { street1: '', street2: '', city: '', state: '', zip: '', label: 'home', isValidated: false },
      ],
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'addresses',
  })

  const handleEdit = () => {
    form.reset({
      addresses: addresses.length > 0 ? addresses : [
        { street1: '', street2: '', city: '', state: '', zip: '', label: 'home', isValidated: false },
      ],
    })
    setIsEditing(true)
  }

  const handleCancel = () => {
    form.reset({ addresses })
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
      const result = await save(data.addresses as Address[])

      if (result.success) {
        toast.success('Addresses updated successfully')
        setIsEditing(false)
        onUpdate()
      } else {
        toast.error(result.error || 'Failed to update addresses')
      }
    } catch (error) {
      console.error('Save error:', error)
      toast.error('An error occurred while saving')
    } finally {
      setIsSaving(false)
    }
  }

  const handleAddAddress = () => {
    if (fields.length < 5) {
      append({ street1: '', street2: '', city: '', state: '', zip: '', label: 'home', isValidated: false })
    }
  }

  const formatAddress = (address: Address) => {
    const parts = [address.street1]
    if (address.street2) parts.push(address.street2)
    parts.push(`${address.city}, ${address.state} ${address.zip}`)
    return parts.join(', ')
  }

  return (
    <ProfileCard
      title="Addresses"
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
              <AddressField
                key={field.id}
                index={index}
                form={form}
                onRemove={() => remove(index)}
                canRemove={fields.length > 1}
              />
            ))}

            {fields.length < 5 && (
              <Button
                type="button"
                variant="outline"
                onClick={handleAddAddress}
                className="w-full"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Address ({fields.length}/5)
              </Button>
            )}
          </div>
        </Form>
      ) : addresses.length > 0 ? (
        <div className="space-y-4">
          {addresses.map((address, index) => (
            <div key={address.id || index} className="flex items-start gap-3">
              <MapPin className="h-5 w-5 text-muted-foreground mt-0.5 flex-shrink-0" />
              <div>
                <p className="font-medium">
                  {address.label ? ADDRESS_LABELS[address.label] : `Address ${index + 1}`}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatAddress(address)}
                </p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No addresses added</p>
      )}
    </ProfileCard>
  )
}
