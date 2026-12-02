import Link from 'next/link'
import { Download, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { listPeople } from '@/lib/db/repositories/profiles'
import { PersonPage } from '@/components/profile/person-mark'
import { getShownPerson } from '@/lib/profile/guard'
import { MAX_PROFILES, shownName } from '@/lib/profile/types'
import { PASSPHRASE_MIN_LENGTH, getUnlockMethod, recoveryKeyPending, requireUnlocked } from '@/lib/vault'
import { ChangePassphrase } from './change-passphrase'
import { DeleteEverything } from './delete-everything'
import { NewRecoveryKey } from './new-recovery-key'

export const metadata = { title: 'Settings | remove-me' }

export default async function SettingsPage() {
  const vault = await requireUnlocked()
  // Everyone in the vault, by first name: the one screen besides the header and the dashboard that lists them.
  const people = await listPeople(vault)
  // Who is shown now, and the mark of that choice: the page is held to the header it is shown under (`PersonPage`).
  const { activeId, mark } = await getShownPerson(vault)
  const keyNotSaved = recoveryKeyPending()
  // Someone who got in with the recovery key is asked for it again, not for a passphrase they may have forgotten.
  const withRecoveryKey = (await getUnlockMethod()) === 'recovery_key'

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
          Settings
        </h1>

        {people.length > 0 && (
          <section aria-labelledby="people-heading" className="mt-8 max-w-2xl rounded-xl border p-6">
            <h2 id="people-heading" className="text-lg font-semibold">
              People in this vault
            </h2>
            <p className="text-muted-foreground mt-2 text-sm">
              A vault can hold up to {MAX_PROFILES} people of one household. Each has their own profile,
              their own list of brokers for where they live, and their own requests and records. The
              header shows whose are on the screen and switches between them.
            </p>
            <p data-testid="shared-vault-note" className="text-muted-foreground mt-2 text-sm">
              <strong>One passphrase opens everyone’s details.</strong> There is no separate passphrase
              for each person: anyone who can unlock this vault can read and change every person’s
              profile and requests, and a backup holds everyone’s.
            </p>
            <ul data-testid="people-list" className="mt-4 space-y-1 text-sm">
              {people.map((person) => (
                <li key={person.id} data-testid="people-row">
                  <span className="font-medium">{shownName(person.firstName)}</span>
                  {person.id === activeId && <span className="text-muted-foreground"> (shown now)</span>}
                </li>
              ))}
            </ul>
            <p data-testid="people-count" className="text-muted-foreground mt-2 text-sm">
              {people.length} of {MAX_PROFILES}.
            </p>
            {people.length < MAX_PROFILES ? (
              <Button asChild variant="outline" className="mt-4">
                <Link href="/people/new" prefetch={false}>
                  <UserPlus aria-hidden="true" />
                  Add a person
                </Link>
              </Button>
            ) : (
              <p className="mt-4 text-sm">The vault is full. Remove a person before adding another.</p>
            )}
            <p className="text-muted-foreground mt-4 text-sm">
              To remove a person, switch to them in the header and use “Remove this person” at the foot
              of their Profile page.
            </p>
          </section>
        )}

        <section aria-labelledby="passphrase-heading" className="mt-8 max-w-2xl rounded-xl border p-6">
          <h2 id="passphrase-heading" className="text-lg font-semibold">
            Change passphrase
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">
            The new passphrase opens the vault from now on and the old one stops working. Nothing
            stored is rewritten, your recovery key stays the same, and you stay unlocked here.
          </p>
          <p data-testid="old-backups-note" className="text-muted-foreground mt-2 text-sm">
            <strong>Changing the passphrase does not change old backups.</strong> A backup you
            downloaded earlier still opens with the passphrase it was made under. Someone who has
            such a backup and that passphrase can read what is in it, and could also read a later
            copy of this vault’s file, because the key that seals the vault stays the same. If the
            old passphrase may be known to someone else, delete the backups made under it.
          </p>
          <ChangePassphrase minLength={PASSPHRASE_MIN_LENGTH} withRecoveryKey={withRecoveryKey} />
        </section>

        <section id="recovery-key" aria-labelledby="recovery-heading" className="mt-8 max-w-2xl rounded-xl border p-6">
          <h2 id="recovery-heading" className="text-lg font-semibold">
            Recovery key
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">
            The recovery key opens the vault if you forget your passphrase. It is shown only once,
            when it is made. Making a new one stops the old one working, here and nowhere else: a
            backup you downloaded earlier still opens with the recovery key it was made under.
          </p>
          {keyNotSaved && (
            <p data-testid="recovery-key-unconfirmed" className="mt-2 text-sm">
              Nobody has confirmed that the current recovery key was saved. If you do not have it,
              make a new one now.
            </p>
          )}
          <NewRecoveryKey />
        </section>

        <section aria-labelledby="backup-heading" className="mt-8 max-w-2xl rounded-xl border p-6">
          <h2 id="backup-heading" className="text-lg font-semibold">
            Backup
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">
            Downloads a copy of the database file. Your details inside it stay encrypted: it can
            only be read with the passphrase or the recovery key this vault has at the moment you
            download it.
          </p>
          <p data-testid="restore-help" className="text-muted-foreground mt-2 text-sm">
            To restore a backup, choose “Restore from a backup file” on the first screen of an
            install that has no vault. A backup is never restored over an existing vault. To bring
            one back here, use “Delete everything” below first; this vault is then gone, so download
            a backup of it before that if you may want it again.
          </p>
          <Button asChild variant="outline" className="mt-4">
            {/* A plain link, not a router link: the browser must download the file. */}
            <a href="/settings/backup" download>
              <Download aria-hidden="true" />
              Download backup
            </a>
          </Button>
        </section>

        <section
          aria-labelledby="delete-heading"
          className="border-destructive/40 mt-8 max-w-2xl rounded-xl border p-6"
        >
          <h2 id="delete-heading" className="text-lg font-semibold">
            Delete everything
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">
            Deletes the database file from this machine: your profile, every request and its
            history, and the vault itself. This cannot be undone, and a backup you downloaded
            earlier is not affected. It does not tell any broker anything. Afterwards the app
            starts again from the first screen.
          </p>
          <DeleteEverything />
        </section>
      </section>
    </PersonPage>
  )
}
