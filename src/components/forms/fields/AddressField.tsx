'use client'

import { useState } from 'react'
import { UseFormReturn } from 'react-hook-form'
import { X, CheckCircle, XCircle, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { validateAddress, US_STATES } from '@/lib/validation/address'
import type { Address } from '@/types/profile'

interface AddressFieldProps {
  index: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  form: UseFormReturn<any>
  onRemove: () => void
  canRemove: boolean
}

const ADDRESS_LABELS = [
  { value: 'home', label: 'Home' },
  { value: 'work', label: 'Work' },
  { value: 'previous', label: 'Previous' },
  { value: 'other', label: 'Other' },
] as const

export function AddressField({ index, form, onRemove, canRemove }: AddressFieldProps) {
  const [validationStatus, setValidationStatus] = useState<'idle' | 'validating' | 'valid' | 'invalid'>('idle')

  const handleValidate = async () => {
    const address = form.getValues(`addresses.${index}`) as Address

    // Check if required fields are filled
    if (!address.street1 || !address.city || !address.state || !address.zip) {
      return
    }

    setValidationStatus('validating')

    try {
      const result = await validateAddress({
        street1: address.street1,
        street2: address.street2,
        city: address.city,
        state: address.state,
        zip: address.zip,
      })

      if (result.isValid) {
        setValidationStatus('valid')
        form.setValue(`addresses.${index}.isValidated`, true)
      } else {
        setValidationStatus('invalid')
        form.setValue(`addresses.${index}.isValidated`, false)
      }
    } catch {
      setValidationStatus('invalid')
      form.setValue(`addresses.${index}.isValidated`, false)
    }
  }

  return (
    <div className="border rounded-lg p-4 space-y-4 relative">
      {canRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute top-2 right-2"
          onClick={onRemove}
        >
          <X className="h-4 w-4" />
          <span className="sr-only">Remove address</span>
        </Button>
      )}

      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">Address {index + 1}</span>
        {validationStatus === 'valid' && (
          <CheckCircle className="h-4 w-4 text-green-600" />
        )}
        {validationStatus === 'invalid' && (
          <XCircle className="h-4 w-4 text-red-600" />
        )}
      </div>

      <FormField
        control={form.control}
        name={`addresses.${index}.label`}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Type</FormLabel>
            <Select onValueChange={field.onChange} defaultValue={field.value}>
              <FormControl>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                {ADDRESS_LABELS.map((label) => (
                  <SelectItem key={label.value} value={label.value}>
                    {label.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name={`addresses.${index}.street1`}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Street Address *</FormLabel>
            <FormControl>
              <Input placeholder="123 Main St" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name={`addresses.${index}.street2`}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Apartment, Suite, etc.</FormLabel>
            <FormControl>
              <Input placeholder="Apt 4B" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <div className="grid grid-cols-2 gap-4">
        <FormField
          control={form.control}
          name={`addresses.${index}.city`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>City *</FormLabel>
              <FormControl>
                <Input placeholder="San Francisco" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name={`addresses.${index}.state`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>State *</FormLabel>
              <Select onValueChange={field.onChange} defaultValue={field.value}>
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select state" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {US_STATES.map((state) => (
                    <SelectItem key={state.code} value={state.code}>
                      {state.code} - {state.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-4 items-end">
        <FormField
          control={form.control}
          name={`addresses.${index}.zip`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>ZIP Code *</FormLabel>
              <FormControl>
                <Input placeholder="94102" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button
          type="button"
          variant="outline"
          onClick={handleValidate}
          disabled={validationStatus === 'validating'}
        >
          {validationStatus === 'validating' && (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          )}
          Validate
        </Button>
      </div>
    </div>
  )
}
