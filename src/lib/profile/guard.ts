/**
 * The active profile: the person of the household this browser's session
 * works on.
 *
 * - After an unlock it is the first profile that was created. The header
 *   switches to another (`switchProfileAction`).
 * - The choice is kept in the server's memory beside the vault's key
 *   (`getSessionPerson`). It is in no cookie, no URL and no browser
 *   storage, and it goes with the lock.
 * - Every page and server action that shows or changes a person's data
 *   starts with one of the two guards below and uses the `vault` it gets
 *   back. That handle is a `ProfileVault`: the repositories put its profile
 *   ID into every query, so a request, complaint or one-off action of
 *   anyone else is "not found", whatever ID the browser sent.
 */
import 'server-only'
import { redirect } from 'next/navigation'
import { getFirstProfile, getProfileById, type Profile } from '@/lib/db/repositories/profiles'
import {
  getSessionPerson,
  requireUnlocked,
  requireUnlockedForAction,
  type UnlockedVault,
} from '@/lib/vault'
import { forProfile, type ProfileVault } from './scope'

/** The person a page or an action works on, with the handle for their rows. */
export interface ActivePerson {
  /** Sealing access, for this person's rows only. */
  vault: ProfileVault
  profile: Profile
}

/**
 * The profile this session works on: the one chosen, or, when none was
 * chosen (or the one chosen has since been removed), the first created.
 * `null` when no profile has been saved yet.
 */
export async function getActiveProfile(vault: UnlockedVault): Promise<Profile | null> {
  const chosen = (await getSessionPerson())?.profileId
  if (chosen) {
    const profile = await getProfileById(vault, chosen)
    if (profile) return profile
  }
  return getFirstProfile(vault)
}

/**
 * Guard for pages that show a person's data. Redirects to `/setup` or
 * `/unlock` when the vault is not unlocked for this request, and to the
 * onboarding wizard when no profile has been saved yet; otherwise returns
 * the active profile and the handle for its rows.
 *
 *   const { vault, profile } = await requireProfile()
 *   const request = await getRequest(vault, id)   // null for anyone else's
 */
export async function requireProfile(): Promise<ActivePerson> {
  const vault = await requireUnlocked()
  const profile = await getActiveProfile(vault)
  if (!profile) redirect('/onboarding')
  return { vault: forProfile(vault, profile.id), profile }
}

export type ProfileActionGuard =
  | ({ ok: true } & ActivePerson)
  | { ok: false; reason: 'uninitialised' | 'locked' | 'no_profile'; error: string }

/**
 * Guard for server actions that read or change a person's data. Never
 * redirects: returns `{ ok: false, error }` for the action to pass back.
 *
 *   const guard = await requireProfileForAction()
 *   if (!guard.ok) return { error: guard.error }
 *   await saveDraft(guard.vault, id, wording, version)   // refused for anyone else's request
 */
export async function requireProfileForAction(): Promise<ProfileActionGuard> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return guard
  const profile = await getActiveProfile(guard.vault)
  if (!profile) return { ok: false, reason: 'no_profile', error: 'Save your profile first.' }
  return { ok: true, vault: forProfile(guard.vault, profile.id), profile }
}
