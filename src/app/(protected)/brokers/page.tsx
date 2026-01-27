import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { BrokerList } from '@/components/brokers/BrokerList'
import { DiscoverButton } from '@/components/brokers/DiscoverButton'

export const metadata = {
  title: 'Data Brokers | DataBrokerRemover',
  description: 'Browse known data brokers and their opt-out processes',
}

export default async function BrokersPage() {
  const supabase = await createClient()

  // Get current user
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Get profile to check onboarding status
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
        <div className="mb-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Data Brokers</h2>
              <p className="text-muted-foreground mt-1">
                Browse known data brokers and their opt-out processes. Search by name or filter by category and opt-out method.
              </p>
            </div>
            <div className="flex-shrink-0">
              <DiscoverButton />
            </div>
          </div>
        </div>

        <BrokerList />
      </main>
    </div>
  )
}
