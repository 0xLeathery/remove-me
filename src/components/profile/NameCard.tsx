'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { ProfileCard } from './ProfileCard'
import { Input } from '@/components/ui/input'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import type { SaveResult } from '@/types/profile'

const nameSchema = z.object({
  firstName: z.string().min(1, 'First name required'),
  lastName: z.string().min(1, 'Last name required'),
  middleName: z.string().optional(),
})

type NameFormData = z.infer<typeof nameSchema>

interface NameCardProps {
  firstName: string
  lastName: string
  middleName?: string
  /** Stores the edited name. Supplied by the page that owns the data. */
  save: (data: { firstName: string; lastName: string; middleName?: string }) => Promise<SaveResult>
  onUpdate: () => void
}

/**
 * Card component for displaying and editing name fields.
 */
export function NameCard({ firstName, lastName, middleName, save, onUpdate }: NameCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const form = useForm<NameFormData>({
    resolver: zodResolver(nameSchema),
    defaultValues: {
      firstName,
      lastName,
      middleName: middleName || '',
    },
  })

  const handleEdit = () => {
    form.reset({ firstName, lastName, middleName: middleName || '' })
    setIsEditing(true)
  }

  const handleCancel = () => {
    form.reset({ firstName, lastName, middleName: middleName || '' })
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
      const result = await save({
        firstName: data.firstName,
        lastName: data.lastName,
        middleName: data.middleName || undefined,
      })

      if (result.success) {
        toast.success('Name updated successfully')
        setIsEditing(false)
        onUpdate()
      } else {
        toast.error(result.error || 'Failed to update name')
      }
    } catch (error) {
      console.error('Save error:', error)
      toast.error('An error occurred while saving')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <ProfileCard
      title="Name"
      isEditing={isEditing}
      onEdit={handleEdit}
      onCancel={handleCancel}
      onSave={handleSave}
      isSaving={isSaving}
    >
      {isEditing ? (
        <Form {...form}>
          <div className="space-y-4">
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>First Name *</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="middleName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Middle Name</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Last Name *</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </Form>
      ) : (
        <div className="space-y-1">
          <p className="text-lg font-medium">
            {firstName} {middleName ? `${middleName} ` : ''}{lastName}
          </p>
          <p className="text-sm text-muted-foreground">
            {middleName ? 'First, middle, and last name' : 'First and last name'}
          </p>
        </div>
      )}
    </ProfileCard>
  )
}
