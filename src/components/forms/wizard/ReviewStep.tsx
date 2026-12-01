'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Pencil, CheckCircle } from 'lucide-react'
import { useWizardStore } from '@/stores/wizard-store'
import type { SaveResult, WizardData } from '@/types/profile'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

interface ReviewStepProps {
  /** Stores the finished wizard data. Supplied by the page that owns the data. */
  save: (data: WizardData) => Promise<SaveResult>
}

export function ReviewStep({ save }: ReviewStepProps) {
  const router = useRouter()
  const { data, setStep, reset } = useWizardStore()
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    setIsSaving(true)
    setError(null)

    try {
      const result = await save(data)

      if (result.success) {
        // Clear wizard state
        reset()
        // Redirect to profile page
        router.push('/profile')
      } else {
        setError(result.error || 'Failed to save profile')
      }
    } catch {
      setError('An unexpected error occurred')
    } finally {
      setIsSaving(false)
    }
  }

  const formatAddressLabel = (label?: string) => {
    if (!label) return ''
    return label.charAt(0).toUpperCase() + label.slice(1)
  }

  return (
    <div className="space-y-6">
      {/* Name Card */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardTitle className="text-lg">Name</CardTitle>
            <CardDescription>Your legal name</CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setStep(1)}
          >
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </Button>
        </CardHeader>
        <CardContent>
          <p className="text-lg font-medium">
            {data.firstName}{' '}
            {data.middleName && `${data.middleName} `}
            {data.lastName}
          </p>
        </CardContent>
      </Card>

      {/* Addresses Card */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardTitle className="text-lg">Addresses</CardTitle>
            <CardDescription>
              {data.addresses?.length || 0} address{(data.addresses?.length || 0) !== 1 ? 'es' : ''}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setStep(2)}
          >
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </Button>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {data.addresses?.map((address, index) => (
              <li key={index} className="border-l-2 pl-3">
                <div className="flex items-center gap-2">
                  {address.label && (
                    <span className="text-xs font-medium text-muted-foreground uppercase">
                      {formatAddressLabel(address.label)}
                    </span>
                  )}
                  {address.isValidated && (
                    <CheckCircle className="h-3 w-3 text-green-600" />
                  )}
                </div>
                <p>{address.street1}</p>
                {address.street2 && <p>{address.street2}</p>}
                <p>
                  {address.city}, {address.state} {address.zip}
                </p>
              </li>
            ))}
            {(!data.addresses || data.addresses.length === 0) && (
              <li className="text-muted-foreground">No addresses added</li>
            )}
          </ul>
        </CardContent>
      </Card>

      {/* Phones Card */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardTitle className="text-lg">Phone Numbers</CardTitle>
            <CardDescription>
              {data.phones?.length || 0} phone number{(data.phones?.length || 0) !== 1 ? 's' : ''}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setStep(3)}
          >
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </Button>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {data.phones?.map((phone, index) => (
              <li key={index} className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground uppercase w-16">
                  {phone.type}
                </span>
                <span>{phone.number}</span>
              </li>
            ))}
            {(!data.phones || data.phones.length === 0) && (
              <li className="text-muted-foreground">No phone numbers added</li>
            )}
          </ul>
        </CardContent>
      </Card>

      {/* Emails Card */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardTitle className="text-lg">Email Addresses</CardTitle>
            <CardDescription>
              {data.emails?.length || 0} email address{(data.emails?.length || 0) !== 1 ? 'es' : ''}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setStep(4)}
          >
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </Button>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {data.emails?.map((email, index) => (
              <li key={index} className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground uppercase w-16">
                  {email.type}
                </span>
                <span>{email.address}</span>
              </li>
            ))}
            {(!data.emails || data.emails.length === 0) && (
              <li className="text-muted-foreground">No email addresses added</li>
            )}
          </ul>
        </CardContent>
      </Card>

      {/* Error message */}
      {error && (
        <div className="rounded-md bg-destructive/15 p-4 text-destructive text-sm">
          {error}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex justify-between pt-4">
        <Button variant="outline" onClick={() => setStep(4)} disabled={isSaving}>
          Back
        </Button>
        <Button onClick={handleSave} disabled={isSaving}>
          {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save Profile
        </Button>
      </div>
    </div>
  )
}
