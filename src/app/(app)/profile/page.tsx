import { getContactMailbox } from '@/lib/db/repositories/identifiers'
import { getProfile } from '@/lib/db/repositories/profiles'
import { DEFAULT_COUNTRY, splitJurisdiction } from '@/lib/jurisdictions'
import { requireUnlocked } from '@/lib/vault'
import { ProfileForm } from './profile-form'

export const metadata = { title: 'Profile | remove-me' }

export default async function ProfilePage() {
  const vault = await requireUnlocked()

  const profile = await getProfile(vault)
  const mailbox = profile ? await getContactMailbox(vault, profile.id) : null
  const place = profile ? splitJurisdiction(profile.jurisdiction) : null

  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        Profile
      </h1>
      <p className="text-muted-foreground mt-2 max-w-xl">
        These details go into the letters you prepare, so a broker can find your records and
        reply to you. They are stored encrypted on this machine and are sent nowhere by this
        app.
      </p>

      <ProfileForm
        initial={{
          firstName: profile?.firstName ?? '',
          lastName: profile?.lastName ?? '',
          email: mailbox?.value ?? '',
          country: place?.country ?? DEFAULT_COUNTRY,
          region: place?.region ?? '',
        }}
      />
    </section>
  )
}
