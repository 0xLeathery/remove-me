import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { ProfileView } from './profile-view'

export default async function ProfilePage() {
  const supabase = await createClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Get profile data (encrypted - just checking if onboarding is complete)
  const { data: profile } = await supabase
    .from('profiles')
    .select('onboarding_completed')
    .eq('id', user.id)
    .single()

  // If onboarding not complete, redirect to onboarding
  if (!profile?.onboarding_completed) {
    redirect('/onboarding')
  }

  // ProfileView is a client component that handles loading/decrypting profile data
  return <ProfileView />
}
