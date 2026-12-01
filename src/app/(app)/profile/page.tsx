import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'Profile | remove-me' }

export default async function ProfilePage() {
  await requireUnlocked()

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Profile
      </h1>
      <p className="text-muted-foreground mt-2">Your name and contact email will be kept here, encrypted. This screen is not built yet.</p>
    </section>
  )
}
