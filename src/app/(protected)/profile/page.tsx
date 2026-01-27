import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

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

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container mx-auto px-4 py-4">
          <h1 className="text-xl font-semibold">DataBrokerRemover</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="mx-auto max-w-2xl">
          <div className="mb-6">
            <h2 className="text-2xl font-bold tracking-tight">Your Profile</h2>
            <p className="text-muted-foreground">
              Your profile has been saved securely.
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Profile Complete</CardTitle>
              <CardDescription>
                Your personal information has been encrypted and stored.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">
                Full profile management will be available in a future update.
                Your data is securely encrypted and ready for use in data broker removal requests.
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}
