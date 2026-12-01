import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'Requests | remove-me' }

export default async function RequestsPage() {
  await requireUnlocked()

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Requests
      </h1>
      <p className="text-muted-foreground mt-2">The requests you prepare will be listed here. This screen is not built yet.</p>
    </section>
  )
}
