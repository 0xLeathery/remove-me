import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PersonPage } from '@/components/profile/person-mark'
import { countProfiles } from '@/lib/db/repositories/profiles'
import { getShownPerson } from '@/lib/profile/guard'
import { requireUnlocked } from '@/lib/vault'

export const metadata = { title: 'A name cannot be read | remove-me' }

/**
 * Where every page of a person is sent when that person's stored name does
 * not open (`requireProfile`): the part of the file that holds it is
 * damaged, or was changed outside the app.
 *
 * Their pages cannot be shown, because a letter, a record and the removal
 * check all start from the name. Everything else keeps working: the header
 * still lists everyone and switches between them, and Settings still
 * downloads a backup or deletes everything. This page says so. Its address
 * names nobody, and it shows nothing from the vault.
 */
export default async function UnreadablePersonPage() {
  const vault = await requireUnlocked()
  const { profile, activeId, mark } = await getShownPerson(vault)
  if (activeId === null) redirect('/onboarding')
  // Whoever is shown now can be read (another person was chosen, or a backup was restored): nothing to say here.
  if (profile) redirect('/dashboard')
  const others = countProfiles() > 1

  return (
    <PersonPage mark={mark}>
      <section aria-labelledby="page-heading">
        <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
          This person’s name cannot be read
        </h1>
        <div
          role="alert"
          data-testid="person-unreadable"
          className="mt-6 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
        >
          <p>
            <strong>The name stored for this person could not be opened with this vault’s key.</strong>{' '}
            The part of the file that holds it has been damaged, or was changed outside this app. Their
            pages are not shown: every letter and every record starts from the name.
          </p>
          <p className="mt-2">
            <strong>The rest of the vault is not affected.</strong>{' '}
            {others
              ? 'Choose another person in the list at the top of the page: their pages open as usual.'
              : 'There is nobody else in this vault to show.'}{' '}
            Nothing was changed by showing this notice.
          </p>
          <p className="mt-2">
            If you have a backup from before this happened, the name is readable there. To look at one,
            restore it on an install of this app that has no vault.{' '}
            <Link href="/settings" prefetch={false} className="underline underline-offset-4">
              Settings
            </Link>{' '}
            still works: you can download a backup of the vault as it is now, or delete everything.
          </p>
          <p className="mt-2">
            This person cannot be removed by themselves here: removing a person asks for their first
            name, which is what cannot be read.
          </p>
        </div>
      </section>
    </PersonPage>
  )
}
