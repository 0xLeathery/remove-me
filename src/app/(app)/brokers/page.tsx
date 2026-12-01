import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'Brokers | remove-me' }

export default async function BrokersPage() {
  await requireUnlocked()

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Brokers
      </h1>
      <p className="text-muted-foreground mt-2">The verified broker registry will be listed here. It is not built yet.</p>
    </section>
  )
}
