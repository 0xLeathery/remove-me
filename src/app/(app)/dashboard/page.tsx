import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'Dashboard | remove-me' }

export default async function DashboardPage() {
  await requireUnlocked()

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Dashboard
      </h1>
      <p className="text-muted-foreground mt-2">Your requests and their due dates will be listed here. Nothing has been prepared yet.</p>
    </section>
  )
}
