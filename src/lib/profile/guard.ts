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
 *   starts with one of the guards below and uses the `vault` it gets
 *   back. That handle is a `ProfileVault`: the repositories put its profile
 *   ID into every query, so a request, complaint or one-off action of
 *   anyone else is "not found", whatever ID the browser sent.
 *
 * The person mark (`src/lib/profile/mark.ts`) ties a page to the person it
 * was rendered for:
 *
 * - A page guard returns the mark together with the profile, read in one
 *   step. The page hands it to its forms (`PersonPage`).
 * - An action guard **takes** the mark the form sent, and refuses when it
 *   is missing or is not the session's mark now: the page was rendered
 *   for someone the session no longer works on, and "the active person"
 *   is not who that page showed. The parameter is required, so an action
 *   cannot be written without presenting a mark, and
 *   `src/app/__tests__/other-profile.test.ts` calls every action with a
 *   stale mark and with none.
 * - The mark and the profile are read together, and the profile the guard
 *   returns is the one the mark stands for. A switch that lands after the
 *   guard has answered changes nothing for the action: it writes for the
 *   person its page showed.
 */
import 'server-only'
import { redirect } from 'next/navigation'
import { findPerson, type Profile } from '@/lib/db/repositories/profiles'
import {
  getSessionPerson,
  requireUnlocked,
  requireUnlockedForAction,
  settleProfile,
  type UnlockedVault,
} from '@/lib/vault'
import { PERSON_CHANGED, PERSON_FIELD } from './mark'
import { forProfile, type ProfileVault } from './scope'
import { UNREADABLE_PERSON } from './types'

/** The person a page or an action works on, with the handle for their rows. */
export interface ActivePerson {
  /** Sealing access, for this person's rows only. */
  vault: ProfileVault
  profile: Profile
}

/** The person a page shows, with the mark its forms send back (see `PersonPage`). */
export interface ShownPerson extends ActivePerson {
  mark: string
}

interface Reading {
  /** The session's mark when the profile was read. Empty when there is no session. */
  mark: string
  /**
   * The ID of the profile the mark stands for, or `null` when no profile
   * has been saved yet. Known also when that person's name cannot be read.
   */
  activeId: string | null
  /**
   * That person's profile. `null` when no profile has been saved yet, and
   * when their stored name does not open (`activeId` then says who).
   */
  profile: Profile | null
  /**
   * The profile is not the one the mark stands for: the session's chosen
   * person is no longer in the vault (removed a moment ago) and the first
   * profile is given in their place, or the choice changed while this was
   * being read. A page may show the profile; a write must be refused.
   */
  unsettled: boolean
}

/**
 * Who the session works on, and the mark of that choice, read together.
 *
 * A session that has chosen nobody works on the first profile created.
 * That profile is then recorded as the session's choice under the same
 * mark (`settleProfile`), so the mark keeps standing for that person: if
 * they are removed, a page still holding the mark finds nobody, not
 * whoever is first afterwards.
 *
 * A person whose stored name does not open is still who the session works
 * on (`findPerson`): reading them does not throw, so the frame around
 * every screen, and the pages of everyone else, keep working.
 */
async function readActive(vault: UnlockedVault): Promise<Reading> {
  const session = await getSessionPerson()
  if (!session) {
    const first = await findPerson(vault, null)
    return { mark: '', activeId: first?.id ?? null, profile: first?.profile ?? null, unsettled: true }
  }
  const { mark, profileId } = session

  if (profileId !== null) {
    const chosen = await findPerson(vault, profileId)
    if (chosen) return { mark, activeId: chosen.id, profile: chosen.profile, unsettled: false }
    const first = await findPerson(vault, null)
    return { mark, activeId: first?.id ?? null, profile: first?.profile ?? null, unsettled: true }
  }

  const first = await findPerson(vault, null)
  if (!first) return { mark, activeId: null, profile: null, unsettled: false }
  return { mark, activeId: first.id, profile: first.profile, unsettled: !(await settleProfile(mark, first.id)) }
}

/** Who a page or the frame shows, with the mark of that choice. */
export interface Shown {
  /** Their profile; `null` when no profile has been saved yet, or when their name cannot be read. */
  profile: Profile | null
  /** Their profile's ID; `null` only when no profile has been saved yet. */
  activeId: string | null
  mark: string
}

/**
 * The profile this session works on and the mark of that choice: the one
 * chosen, or, when none was chosen (or the one chosen has since been
 * removed), the first created. For pages and the layout; an action uses
 * `requireProfileForAction`.
 *
 * `profile` is `null` when no profile has been saved yet (`activeId` is
 * `null` too), and when the person shown is one whose stored name does not
 * open (`activeId` says who): the frame names them "A person whose name
 * cannot be read", and a page for them shows a notice instead.
 */
export async function getShownPerson(vault: UnlockedVault): Promise<Shown> {
  let reading = await readActive(vault)
  // The choice changed while it was being read: read it once more, so the page and its mark agree.
  if (reading.unsettled) reading = await readActive(vault)
  return { profile: reading.profile, activeId: reading.activeId, mark: reading.mark }
}

/** The profile this session works on (see `getShownPerson`), or `null` when none has been saved yet or it cannot be read. */
export async function getActiveProfile(vault: UnlockedVault): Promise<Profile | null> {
  return (await getShownPerson(vault)).profile
}

/** Where a page for a person whose name cannot be read is sent: a notice that says so, and names nobody. */
export const UNREADABLE_PERSON_PATH = '/people/unreadable'

/**
 * Guard for pages that show a person's data. Redirects to `/setup` or
 * `/unlock` when the vault is not unlocked for this request, to the
 * onboarding wizard when no profile has been saved yet, and to the notice
 * at `UNREADABLE_PERSON_PATH` when the active person's stored name does
 * not open; otherwise returns
 * the active profile, the handle for its rows, and the mark to give the
 * page's forms.
 *
 *   const { vault, profile, mark } = await requireProfile()
 *   const request = await getRequest(vault, id)   // null for anyone else's
 *   return <PersonPage mark={mark}>...</PersonPage>
 */
export async function requireProfile(): Promise<ShownPerson> {
  const vault = await requireUnlocked()
  const { profile, activeId, mark } = await getShownPerson(vault)
  if (activeId === null) redirect('/onboarding')
  // Their stored name does not open: nothing of theirs can be shown or written from it.
  if (!profile) redirect(UNREADABLE_PERSON_PATH)
  return { vault: forProfile(vault, profile.id), profile, mark }
}

/**
 * Guard for pages that work on the household and show no one person's
 * data (the first-run wizard, "Add a person"), but whose form still
 * writes on behalf of the session as the page saw it. Redirects like
 * `requireUnlocked`, and returns the mark to give the page's forms.
 */
export async function requirePersonMark(): Promise<{ vault: UnlockedVault; mark: string }> {
  const vault = await requireUnlocked()
  return { vault, mark: (await getSessionPerson())?.mark ?? '' }
}

/** The answer of an action guard to a mark that is missing or is not the session's now. */
const OTHER_PERSON = { ok: false, reason: 'other_person', error: PERSON_CHANGED } as const

/** The mark a form or a call presented: the form's `person` field, or the value itself. */
function presentedMark(presented: unknown): string | null {
  const value = presented instanceof FormData ? presented.get(PERSON_FIELD) : presented
  return typeof value === 'string' && value.length > 0 ? value : null
}

export type MarkActionGuard =
  | { ok: true; vault: UnlockedVault }
  | { ok: false; reason: 'uninitialised' | 'locked' | 'other_person'; error: string }

/**
 * Guard for the server actions that add a person (the first profile of a
 * vault included): there may be no profile yet, so there is no handle for
 * one, but the page must still be the session's current one. Never
 * redirects.
 *
 * @param presented the form the browser posted (its `person` field is the
 *   mark), or the mark itself for an action that takes arguments
 */
export async function requireMarkForAction(presented: unknown): Promise<MarkActionGuard> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return guard
  const mark = presentedMark(presented)
  if (mark === null || mark !== (await getSessionPerson())?.mark) return OTHER_PERSON
  return guard
}

export type ProfileActionGuard =
  | ({ ok: true } & ActivePerson)
  | { ok: false; reason: 'uninitialised' | 'locked' | 'other_person' | 'no_profile' | 'unreadable_person'; error: string }

/**
 * Guard for server actions that read or change a person's data. Never
 * redirects: returns `{ ok: false, error }` for the action to pass back.
 *
 *   const guard = await requireProfileForAction(formData)
 *   if (!guard.ok) return { error: guard.error }
 *   await saveDraft(guard.vault, id, wording, version)   // refused for anyone else's request
 *
 * @param presented the form the browser posted (its `person` field is the
 *   mark the page was rendered with), or the mark itself for an action
 *   that takes arguments. When it is missing, or is not the session's mark
 *   now, the answer is `PERSON_CHANGED` and the action must write nothing.
 */
export async function requireProfileForAction(presented: unknown): Promise<ProfileActionGuard> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return guard

  const mark = presentedMark(presented)
  if (mark === null) return OTHER_PERSON
  const reading = await readActive(guard.vault)
  // Not the session's mark, or no longer the person that mark stood for.
  if (reading.mark !== mark || reading.unsettled) return OTHER_PERSON
  if (reading.activeId === null) return { ok: false, reason: 'no_profile', error: 'Save your profile first.' }
  // The person the mark stands for is in the vault, and their name does not
  // open. Nothing is written for them, and nobody else's handle is given.
  if (!reading.profile) return { ok: false, reason: 'unreadable_person', error: UNREADABLE_PERSON }
  return { ok: true, vault: forProfile(guard.vault, reading.profile.id), profile: reading.profile }
}
