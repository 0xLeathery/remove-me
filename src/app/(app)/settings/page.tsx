import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'Settings | remove-me' }

export default async function SettingsPage() {
  await requireUnlocked()

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Settings
      </h1>
      <p className="text-muted-foreground mt-2">Backup and removal of all stored data will be here. This screen is not built yet.</p>
    </section>
  )
}
