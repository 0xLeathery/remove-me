'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  ProfileExistsError,
  ProfileLimitError,
  ProfilesChangedError,
  createProfile,
  findPerson,
} from '@/lib/db/repositories/profiles'
import { getRequestSummary } from '@/lib/db/repositories/requests'
import { getShownPerson, requireMarkForAction, requireProfileForAction } from '@/lib/profile/guard'
import { removePerson, type RemovePersonFailure, type VaultSecret } from '@/lib/profile/remove'
import { MAX_PROFILES, type SaveResult } from '@/lib/profile/types'
import { fieldErrors, profileInputSchema } from '@/lib/validation/profile'
import { PASSPHRASE_MAX_LENGTH, chooseProfile, getUnlockMethod, requireUnlockedForAction } from '@/lib/vault'

/*
 * The household's own actions: who is in the vault, and whose profile the
 * session works on.
 *
 * One passphrase opens everyone's details, so anyone who has unlocked the
 * vault may switch to or add a person. What these actions guard is that
 * nothing happens by accident or by a stale page: a person is added only
 * to the vault as the page read it, and removed only by their first name,
 * from a page rendered for them, and with the vault's passphrase (or its
 * recovery key) given again: an unlocked session is not enough for that.
 *
 * Switching is the one action here that presents no person mark: it names
 * the person to show by their ID, writes no row, and is how a page that
 * shows someone else gets back in step.
 */

export interface PeopleState {
  error?: string
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.slice(0, 200) : ''
}

/**
 * Where a switch lands: the list page of the section it was made from.
 * Never a page of one request or one broker, which belongs to the person
 * (or the country) that was being shown.
 */
const SECTIONS: ReadonlyMap<string, string> = new Map([
  ['dashboard', '/dashboard'],
  ['brokers', '/brokers'],
  ['requests', '/requests'],
  ['other-actions', '/other-actions'],
  ['profile', '/profile'],
  ['settings', '/settings'],
  ['people', '/settings'],
])

/**
 * Switches whose profile this session works on, then shows the same kind
 * of page for that person.
 *
 * The choice is kept in the server's memory beside the vault's key. The
 * page it redirects to has no ID of a person in its address, and nothing is
 * written to a cookie or a file. Every page is marked to be read afresh,
 * so none can show the person who was active before; pages left open in
 * other tabs notice the switch and read themselves again (`VaultWatch`),
 * and whatever they send before they do is refused: the switch gave the
 * session a new person mark. A "switch" to the person the session already
 * works on changes nothing and keeps the mark, so no other tab loses what
 * is typed in it.
 *
 * Form fields:
 * - `profile`: the ID of the profile to switch to.
 * - `from`: the section the switch was made from (`requests`, `brokers`,
 *   ...), the first part of the page's address. Unknown values go to the
 *   dashboard.
 * - `request` (optional, from a row of the dashboard's "Everyone"): a
 *   request of that person to open. It is opened only when it is theirs.
 */
export async function switchProfileAction(_previous: PeopleState, formData: FormData): Promise<PeopleState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const profileId = text(formData.get('profile'))
  // Whether there is such a person, not what they are called: someone whose
  // name cannot be read can be switched to (their pages say so) and away from.
  const target = profileId.length > 0 ? await findPerson(guard.vault, profileId) : null
  // Who is shown now is settled first, so that choosing them again is seen to change nothing.
  await getShownPerson(guard.vault)
  const mark = target ? await chooseProfile(target.id) : null
  if (!target || mark === null) {
    return { error: 'That person is not in this vault. Reload the page to see who is.' }
  }
  revalidatePath('/', 'layout')

  // A map, so that only these names are found: `constructor` and the like are not sections.
  let destination = SECTIONS.get(text(formData.get('from'))) ?? '/dashboard'
  const requestId = text(formData.get('request'))
  if (requestId.length > 0) {
    // Looked up as the person now active, under the mark of the choice just made:
    // anyone else's request is not found, and is not opened.
    const person = await requireProfileForAction(mark)
    const theirs = person.ok && person.profile.id === target.id && getRequestSummary(person.vault, requestId) !== null
    destination = theirs ? `/requests/${requestId}` : '/requests'
  }
  redirect(destination)
}

/**
 * "Add a person": saves everything the wizard collected as one more
 * profile, in one transaction, and makes that person the active one.
 *
 * @param input the wizard's entries as typed, as for the first profile.
 *   Validated here; the browser's own check is not trusted. Nothing is logged.
 * @param held how many people the vault held when the page was opened. A
 *   person is added only while it still holds that many, so a button
 *   pressed twice, or the same form in two tabs, adds one person.
 * @param mark the person mark the page was rendered with. Adding a person
 *   changes who the session works on, so it is done only from a page that
 *   is still the session's current one.
 */
export async function addPersonAction(input: unknown, held: unknown, mark: unknown): Promise<SaveResult> {
  const guard = await requireMarkForAction(mark)
  if (!guard.ok) return { ok: false, error: guard.error }

  if (typeof held !== 'number' || !Number.isInteger(held) || held < 1) {
    return { ok: false, error: 'Open “Add a person” from Settings and try again.' }
  }
  const parsed = profileInputSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Some entries need another look.', fieldErrors: fieldErrors(parsed.error) }
  }

  try {
    const added = await createProfile(guard.vault, parsed.data, { after: held })
    await chooseProfile(added.id)
  } catch (error) {
    if (error instanceof ProfileLimitError) {
      return { ok: false, error: `This vault already holds ${MAX_PROFILES} people, which is the most it takes.` }
    }
    if (error instanceof ProfilesChangedError || error instanceof ProfileExistsError) {
      return {
        ok: false,
        error:
          'The people in this vault changed while you were filling this in. Nobody was added. Check Settings before you try again.',
      }
    }
    throw error
  }

  revalidatePath('/', 'layout')
  return { ok: true }
}

const REMOVE_MESSAGES: Record<Exclude<RemovePersonFailure, 'wrong_secret'>, string> = {
  // Capitals and spaces around the name are forgiven (`isSameFirstName`), so the message does not ask for an exact copy.
  name_mismatch: 'Type their first name to confirm.',
  last_person:
    'This is the only person in the vault, so they cannot be removed. To remove everything, use “Delete everything” in Settings.',
  not_found: 'This person is no longer in the vault. Reload the page.',
}

/**
 * "Remove this person": removes the **active** person from the vault with
 * everything of theirs (profile, details, requests and their history,
 * one-off record), in one transaction. Nobody else's rows are touched, and
 * no broker is told anything.
 *
 * The form names nobody: who goes is whoever the session works on, and
 * only when
 * - the form came from a page rendered for them (its person mark is the
 *   session's): a page left showing someone else removes nobody;
 * - the first name typed is theirs, compared here on the server;
 * - the vault's secret, typed again for this, opens the vault. Which
 *   secret is decided by how the session was unlocked, not by what the
 *   form sends: the passphrase, or, for someone who got in with the
 *   recovery key, the recovery key. Being unlocked is not enough.
 *
 * The last person in a vault cannot be removed. Afterwards the session
 * works on the first person who is left, and their dashboard is shown.
 * (A redirect, not an answer for the form to act on: the page the form was
 * on is itself read afresh for the next person, and the form is gone.)
 *
 * Form fields: `firstName`, as typed; `passphrase` or `recoveryKey`; and
 * the page's person mark. The secret is passed on to the check and to
 * nothing else.
 */
export async function removePersonAction(_previous: PeopleState, formData: FormData): Promise<PeopleState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }
  const withRecoveryKey = (await getUnlockMethod()) === 'recovery_key'

  // Not through `text()`: a secret is never cut short to fit.
  const proof = formData.get(withRecoveryKey ? 'recoveryKey' : 'passphrase')
  if (typeof proof !== 'string' || proof.length === 0 || proof.length > 4 * PASSPHRASE_MAX_LENGTH) {
    return { error: withRecoveryKey ? 'Enter your recovery key to confirm.' : 'Enter the vault’s passphrase to confirm.' }
  }
  const secret: VaultSecret = withRecoveryKey ? { recoveryKey: proof } : { passphrase: proof }

  const result = await removePerson(guard.vault, text(formData.get('firstName')), secret)
  if (!result.ok) {
    if (result.reason !== 'wrong_secret') return { error: REMOVE_MESSAGES[result.reason] }
    return {
      error: withRecoveryKey
        ? 'That recovery key is not right. Nobody was removed.'
        : 'That passphrase is not right. Nobody was removed.',
    }
  }

  // Back to the first person created, under a new mark: every open page reads itself again.
  await chooseProfile(null)
  revalidatePath('/', 'layout')
  redirect('/dashboard')
}
