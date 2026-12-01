import Link from 'next/link'
import { VaultWatch } from '@/components/vault/vault-watch'
import { requireUnlocked } from '@/lib/vault'
import { LockButton } from './lock-button'

const navigation = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/brokers', label: 'Brokers' },
  { href: '/requests', label: 'Requests' },
  { href: '/other-actions', label: 'Other actions' },
  { href: '/profile', label: 'Profile' },
  { href: '/settings', label: 'Settings' },
]

/**
 * Frame for every screen behind the vault. The check here covers the first
 * load; each page also calls `requireUnlocked()` itself, because layouts are
 * not re-run when moving between pages.
 *
 * `VaultWatch` is the browser's side of the lock: it takes the page off the
 * screen when the vault is no longer unlocked for this browser (idle limit
 * passed in a tab left open, Back or Forward after a lock, Lock in another
 * tab). The checks above remain the gate.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUnlocked()

  return (
    <div className="bg-background min-h-screen">
      <header className="border-b">
        <div className="container mx-auto flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/dashboard" prefetch={false} className="text-xl font-semibold">
            remove-me
          </Link>
          <nav aria-label="Main" className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm">
            {navigation.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <LockButton />
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <VaultWatch>{children}</VaultWatch>
      </main>
    </div>
  )
}
