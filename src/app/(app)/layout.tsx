import { Fragment } from 'react'
import Link from 'next/link'
import { VaultWatch } from '@/components/vault/vault-watch'
import { listPeople } from '@/lib/db/repositories/profiles'
import { getShownPerson } from '@/lib/profile/guard'
import { shownName } from '@/lib/profile/types'
import { recoveryKeyPending, requireUnlocked } from '@/lib/vault'
import { LockButton } from './lock-button'
import { PersonSwitcher } from './person-switcher'
import { RecoveryKeyWarning } from './recovery-key-warning'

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
 *
 * The header names the person of the household the session works on (their
 * first name) and switches between them. First names are rendered here, on
 * the server, for an unlocked session only. Someone whose stored name does
 * not open is named "A person whose name cannot be read"; everyone else is
 * named and reached as usual. Because a layout is not run
 * again when moving between pages, everything that changes who is shown
 * (a switch, a person added or removed, a changed name) marks the layout
 * to be read afresh, and `VaultWatch` is given the mark of the choice this
 * page was rendered under, to notice a switch made in another tab.
 *
 * Every screen is also started afresh when that mark changes (the `key`
 * around `children`): a switch made in this tab leaves nothing the browser
 * was holding for the person before. A card left in edit mode, an open
 * dialog and a half-typed box are closed and emptied, not carried over
 * under the next person's name. (Each page hands the mark to its own forms
 * itself, see `PersonPage`; the server refuses a write whose mark is not
 * the session's.)
 *
 * While nobody has confirmed that the vault's recovery key was saved, every
 * screen carries a warning under the header. It is worked out here, from
 * the vault, so it is still there after a lock or a restart.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const vault = await requireUnlocked()
  // By first name. A person whose stored name does not open is listed as such
  // and does not stop this frame, which is around every screen, from rendering.
  const people = await listPeople(vault)
  // Who is shown and the mark of that choice, read together.
  const { activeId, mark: person } = await getShownPerson(vault)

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
          {activeId !== null && (
            <PersonSwitcher
              // A new choice of person starts the list afresh.
              key={person}
              people={people.map(({ id, firstName }) => ({ id, firstName: shownName(firstName) }))}
              activeId={activeId}
            />
          )}
          <LockButton />
        </div>
      </header>

      {recoveryKeyPending() && <RecoveryKeyWarning />}

      <main className="container mx-auto px-4 py-8">
        <VaultWatch person={person}>
          {/* A new choice of person starts the screen afresh: see the note above. */}
          <Fragment key={person}>{children}</Fragment>
        </VaultWatch>
      </main>
    </div>
  )
}
