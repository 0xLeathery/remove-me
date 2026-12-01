/**
 * "Other things you can do": actions a person takes once, outside any
 * request to a broker. Which ones exist comes from the rule pack of the
 * country the profile says the person lives in, each with the page it was
 * read from and the day. The app only links to them and lets the person
 * note the day they did one. It does nothing on those sites.
 */
import 'server-only'
import { addDays, isIsoDate } from '@/lib/dates'
import { getDoneActions, setActionDone } from '@/lib/db/repositories/one-off-actions'
import type { Profile } from '@/lib/db/repositories/profiles'
import { getRulePack, regimeOf } from '@/lib/registry'
import type { OneOffAction } from '@/lib/registry/schema'
import type { ProfileVault } from '@/lib/profile/scope'

export interface ListedAction {
  action: OneOffAction
  /** The day the person marked it as done, or `null`. */
  doneOn: string | null
}

/**
 * Where the person lives. Whose marks are read and written comes from the
 * handle (`ProfileVault`), never from this.
 */
type Person = Pick<Profile, 'jurisdiction'>

function actionsFor(profile: Person): OneOffAction[] {
  return getRulePack(regimeOf(profile.jurisdiction))?.one_off_actions ?? []
}

/** The one-off actions for the profile's country, each with the day it was marked done, if it was. */
export async function listOneOffActions(vault: ProfileVault, profile: Person): Promise<ListedAction[]> {
  const actions = actionsFor(profile)
  if (actions.length === 0) return []
  const done = await getDoneActions(vault)
  return actions.map((action) => ({ action, doneOn: done[action.id]?.doneOn ?? null }))
}

export type MarkDoneFailure =
  | 'unknown_action'
  | 'invalid_date'
  | 'future_date'
  /** The person is no longer in the vault (removed a moment ago, from another tab). Nothing was written. */
  | 'person_gone'

/**
 * Marks an action as done on `date`. The date may be long ago; it may not
 * be in the future, with one day's tolerance against the server's date
 * because the person may be a day ahead of it.
 */
export async function markActionDone(
  vault: ProfileVault,
  profile: Person,
  actionId: string,
  date: string,
  serverToday: string
): Promise<{ ok: true } | { ok: false; reason: MarkDoneFailure }> {
  if (!actionsFor(profile).some((action) => action.id === actionId)) return { ok: false, reason: 'unknown_action' }
  if (!isIsoDate(date)) return { ok: false, reason: 'invalid_date' }
  if (date > addDays(serverToday, 1)) return { ok: false, reason: 'future_date' }
  if (!(await setActionDone(vault, actionId, date))) return { ok: false, reason: 'person_gone' }
  return { ok: true }
}

/** Takes the "done" mark off an action again. */
export async function clearActionDone(
  vault: ProfileVault,
  profile: Person,
  actionId: string
): Promise<{ ok: true } | { ok: false; reason: 'unknown_action' | 'person_gone' }> {
  if (!actionsFor(profile).some((action) => action.id === actionId)) return { ok: false, reason: 'unknown_action' }
  if (!(await setActionDone(vault, actionId, null))) return { ok: false, reason: 'person_gone' }
  return { ok: true }
}
