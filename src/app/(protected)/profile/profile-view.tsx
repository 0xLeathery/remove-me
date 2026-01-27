'use client'

import { useState, useEffect, useCallback } from 'react'
import { Loader2, FileText } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { NameCard } from '@/components/profile/NameCard'
import { AddressesCard } from '@/components/profile/AddressesCard'
import { PhonesCard } from '@/components/profile/PhonesCard'
import { EmailsCard } from '@/components/profile/EmailsCard'
import { LogoutButton } from '@/components/profile/LogoutButton'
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

  const fetchProfile = useCallback(async () => {
    setIsLoading(true)
    setError(null)

    try {
      const result = await loadProfile()
      if (result.error) {
        setError(result.error)
      } else {
        setProfile(result.profile)
      }
    } catch (e) {
      console.error('Profile load error:', e)
      setError('Failed to load profile')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchProfile()
  }, [fetchProfile])

  const handleUpdate = () => {
    // Refresh profile data after any edit
    fetchProfile()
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
          <Button variant="outline" onClick={fetchProfile} className="mt-4">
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
          <h1 className="text-xl font-semibold">DataBrokerRemover</h1>
          <LogoutButton />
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
            <Link href="/documents">
              <Button variant="outline">
                <FileText className="h-4 w-4 mr-2" />
                Documents
              </Button>
            </Link>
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
