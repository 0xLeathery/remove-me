'use client'

import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { NameCard } from '@/components/profile/NameCard'
import { AddressesCard } from '@/components/profile/AddressesCard'
import { PhonesCard } from '@/components/profile/PhonesCard'
import { EmailsCard } from '@/components/profile/EmailsCard'
import { loadProfile } from '@/lib/profile/load-profile'
import type { Profile } from '@/types/profile'

/**
 * Client component for profile view with decrypted data loading.
 * Handles loading state, error state, and data refresh after edits.
 */
export function ProfileView() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    loadProfile()
      .then((result) => {
        if (!active) return
        if (result.error) {
          setError(result.error)
        } else {
          setError(null)
          setProfile(result.profile)
        }
      })
      .catch(() => {
        if (active) setError('Failed to load profile')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  const handleRetry = () => {
    setIsLoading(true)
    setError(null)
    setReloadKey((key) => key + 1)
  }

  const handleUpdate = () => {
    // Refresh profile data after any edit
    setReloadKey((key) => key + 1)
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" />
          <p className="mt-4 text-muted-foreground">Decrypting your data...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" onClick={handleRetry} className="mt-4">
            Try Again
          </Button>
        </div>
      </div>
    )
  }

  if (!profile) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <p className="text-muted-foreground">No profile data found</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-xl font-semibold">remove-me</Link>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="mx-auto max-w-2xl">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Your Profile</h2>
              <p className="text-muted-foreground">
                View and edit your personal information
              </p>
            </div>
          </div>

          <div className="space-y-6">
            <NameCard
              firstName={profile.firstName}
              lastName={profile.lastName}
              middleName={profile.middleName}
              onUpdate={handleUpdate}
            />

            <AddressesCard
              addresses={profile.addresses}
              onUpdate={handleUpdate}
            />

            <PhonesCard
              phones={profile.phones}
              onUpdate={handleUpdate}
            />

            <EmailsCard
              emails={profile.emails}
              onUpdate={handleUpdate}
            />
          </div>
        </div>
      </main>
    </div>
  )
}
