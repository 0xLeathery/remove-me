/**
 * One person's rows, and nothing of anyone else's.
 *
 * A vault holds a profile for each person of the household. Everything
 * that reads or writes a request, its history or a one-off action takes a
 * `ProfileVault`: the sealing handle together with the ID of the profile
 * whose rows it may touch. The repositories put that ID into every query
 * (`WHERE ... AND profile_id = ?`), so a row of another person is "not
 * found" whatever ID a page or a form sends.
 *
 * Because the profile travels with the handle and not as a second string
 * beside a request's ID, a function cannot be called without saying whose
 * rows it is for, and the two IDs cannot be given in the wrong order.
 *
 * There is one place a page or a server action gets one from: the active
 * profile of the session (`src/lib/profile/guard.ts`). Do not build one
 * from an ID that came from the browser. `src/app/__tests__/other-profile.test.ts`
 * lists the files that may call `forProfile`.
 */
import type { UnlockedVault } from '@/lib/vault'

/** Sealing access, for the rows of one profile. */
export interface ProfileVault extends UnlockedVault {
  /** The profile whose rows this handle reads and writes. */
  readonly profileId: string
}

/** The handle for one profile's rows. See the note above on who may call this. */
export function forProfile(vault: UnlockedVault, profileId: string): ProfileVault {
  if (typeof profileId !== 'string' || profileId.length === 0) {
    throw new Error('A profile ID is required')
  }
  return Object.freeze({ seal: vault.seal, open: vault.open, profileId })
}
