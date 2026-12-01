/**
 * "Check again later": a broker that said a request was done keeps
 * collecting, so the details can come back. Some time after a request is
 * recorded as done, the dashboard reminds the person to check that broker
 * again.
 *
 * - How long is `recheck_days` in the rule pack of where the person lives
 *   (180 for Australia). **It is this app's own choice, not a legal
 *   period**, and the pages say so.
 * - The day is worked out from the date of the completion each time
 *   (`recheckDate` in `lifecycle.ts`). Nothing is stored for it.
 * - The reminder is answered in one of two ways, and each is an event on
 *   the request, so it does not return: "Not needed" (`recheck_dismissed`)
 *   or "Prepare a new request" (`recheck_prepared`), which makes a normal
 *   draft for the same broker, kind and channel, linked to the old request
 *   by `parent_request_id`.
 *
 * Nothing here sends anything, and nothing here changes what a letter says:
 * the new draft is written by the same template as any other request.
 */
import 'server-only'
import { getIdentifiersByIds } from '@/lib/db/repositories/identifiers'
import { getProfileById } from '@/lib/db/repositories/profiles'
import { listRequestEvents } from '@/lib/db/repositories/request-events'
import {
  FollowedRequestChangedError,
  changeRequest,
  getRequest,
  type RequestRecord,
  type RequestSummary,
} from '@/lib/db/repositories/requests'
import { formatPhone } from '@/lib/profile/phone'
import type { ProfileVault } from '@/lib/profile/scope'
import { getBroker, getRulePack, isVerified, regimeOf } from '@/lib/registry'
import { isSealedValueError } from '@/lib/vault/core'
import { webFormDisclosure } from './disclosed'
import { EVENT_TYPES, recheckDate, recheckDue } from './lifecycle'
import { prepareRequest, type Clock } from './prepare'

/**
 * How many days after a request is done this profile's person is reminded
 * to check the broker again: from the rule pack of where they live, or
 * `null` when it gives none (then there is no reminder).
 */
export async function recheckDaysFor(vault: ProfileVault): Promise<number | null> {
  const profile = await getProfileById(vault, vault.profileId)
  return (profile && getRulePack(regimeOf(profile.jurisdiction))?.recheck_days) || null
}

/**
 * Gives each request of a list its day to check again (`recheckAt`), or
 * `null`: what the dashboard needs to show the reminders. `recheckDays` is
 * the number for the person the requests belong to.
 */
export function withRecheck<T extends RequestSummary>(
  requests: readonly T[],
  recheckDays: number | null
): (T & { recheckAt: string | null })[] {
  return requests.map((request) => ({ ...request, recheckAt: recheckDate(request, recheckDays) }))
}

/** A done request of this profile whose reminder is due today, or why there is none to answer. */
async function dueReminder(
  vault: ProfileVault,
  id: string,
  today: string
): Promise<{ ok: true; request: RequestRecord } | { ok: false; reason: 'not_found' | 'not_due' }> {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  const events = await listRequestEvents(vault, id)
  const recheckAt = recheckDate({ status: request.status, events }, await recheckDaysFor(vault))
  if (!recheckDue({ status: request.status, recheckAt }, today)) return { ok: false, reason: 'not_due' }
  return { ok: true, request }
}

export type RecheckFailure =
  | 'not_found'
  /**
   * There is no reminder to answer: the request is not done, its day has
   * not passed, or the reminder was answered already (also a moment ago,
   * from another tab).
   */
  | 'not_due'

/**
 * "Not needed": records on the request that the person does not want to
 * check that broker again. The request stays done, and its reminder does
 * not return.
 */
export async function dismissRecheck(
  vault: ProfileVault,
  id: string,
  clock: Pick<Clock, 'today'>
): Promise<{ ok: true } | { ok: false; reason: RecheckFailure }> {
  const due = await dueReminder(vault, id, clock.today)
  if (!due.ok) return due
  const done = await changeRequest(vault, due.request, {
    event: { type: EVENT_TYPES.recheckDismissed, occurredAt: clock.today },
  })
  return done ? { ok: true } : { ok: false, reason: 'not_due' }
}

/**
 * The IDs of the details the new request gives besides the name and the
 * contact email: those chosen for the old request that the old request
 * really carried, and that the profile still gives as it carried them.
 *
 * The record of what the old request carried is `letter.disclosed`, not
 * the list of what was chosen for it (`identifierIds`): a detail the person
 * took out of the letter by hand is not on the record, and must not come
 * back in a letter the app writes for them. A detail whose value has been
 * changed on the profile since is left out too: the new letter would give
 * the broker a value the old one did not. The person can add either from
 * the Brokers page, in a request they prepare themselves.
 *
 * A request sent before records were kept has none: the new request then
 * gives the name and the contact email only.
 */
async function carriedIdentifierIds(vault: ProfileVault, request: RequestRecord): Promise<string[]> {
  const carried = new Set((request.letter.disclosed ?? []).map((detail) => detail.value))
  if (carried.size === 0) return []
  // The first recorded ID is the contact mailbox, which every request gives anyway.
  const identifiers = await getIdentifiersByIds(vault, vault.profileId, request.letter.identifierIds.slice(1))
  return identifiers
    .filter((identifier) => carried.has(identifier.kind === 'phone' ? formatPhone(identifier.value) : identifier.value))
    .map((identifier) => identifier.id)
}

export type PrepareAgainResult =
  | { ok: true; /** The new draft, or the open draft for that broker and kind that was already there. */ id: string }
  | { ok: false; reason: RecheckFailure }
  | {
      ok: false
      /**
       * - `not_offered`: the broker's entry no longer offers that kind of
       *   request by that channel (or the broker is no longer a checked
       *   entry, or does not cover where the person lives now).
       * - `no_correction`: a correction whose text was not kept.
       * - `no_profile`: the profile has no contact email.
       */
      reason: 'not_offered' | 'no_correction' | 'no_profile'
      /** The broker to offer the prepare form for, when it is still one a request can be prepared for. */
      brokerSlug: string | null
    }

/**
 * "Prepare a new request": from the reminder on a done request, makes a
 * normal draft for the same broker, the same kind of request and the same
 * channel, with the details the old request carried
 * (`carriedIdentifierIds`), dated the person's today. The draft is linked
 * to the old request, the old request gets a `recheck_prepared` event, and
 * its reminder does not return.
 *
 * When the broker's entry no longer offers that kind by that channel, or
 * the old request cannot be written again as it was, nothing is made and
 * the reminder stays: the caller says so and offers the broker's prepare
 * form, where the person chooses for themselves.
 *
 * When the person already has an open draft for that broker and kind, that
 * draft is the new request: it is given back (unlinked, because it was not
 * made here) and the reminder is answered.
 */
export async function prepareAgain(vault: ProfileVault, id: string, clock: Pick<Clock, 'today'>): Promise<PrepareAgainResult> {
  const due = await dueReminder(vault, id, clock.today)
  if (!due.ok) return due
  const { request } = due

  const broker = getBroker(request.brokerSlug)
  const brokerSlug = broker && isVerified(broker) ? broker.slug : null

  const follows = { request, event: { type: EVENT_TYPES.recheckPrepared, occurredAt: clock.today } }
  let prepared
  try {
    prepared = await prepareRequest(vault, {
      brokerSlug: request.brokerSlug,
      kind: request.kind,
      channel: request.channel,
      identifierIds: await carriedIdentifierIds(vault, request),
      correction: request.letter.correction,
      today: clock.today,
      follows,
    })
  } catch (error) {
    // Answered a moment ago, from another tab: there is no reminder any more.
    if (error instanceof FollowedRequestChangedError) return { ok: false, reason: 'not_due' }
    throw error
  }

  if (!prepared.ok) {
    if (prepared.reason === 'no_profile') return { ok: false, reason: 'no_profile', brokerSlug }
    if (prepared.reason === 'correction_required' || prepared.reason === 'correction_too_long') {
      return { ok: false, reason: 'no_correction', brokerSlug }
    }
    return { ok: false, reason: 'not_offered', brokerSlug: prepared.reason === 'not_covered' ? null : brokerSlug }
  }

  if (prepared.reopened) {
    // An open draft was there already: it stands for the new request. The
    // reminder is answered here; when another tab has just answered it,
    // this write is refused and nothing more is needed.
    await changeRequest(vault, request, { event: follows.event })
  }
  return { ok: true, id: prepared.id }
}

/** The contact email a stored record of what a request disclosed gives, or `null` when it gives none. */
function recordedContactEmail(request: RequestRecord): string | null {
  return request.letter.disclosed?.find((detail) => detail.label === 'Email')?.value ?? null
}

/**
 * For a request that was prepared from a reminder: the contact email the
 * earlier request gave and the one this request gives, **when they
 * differ**; otherwise `null`.
 *
 * Every request is written from the mailbox the person has now, so a new
 * request to the same broker can carry another address than the one that
 * broker was given before, and replies will come to it. The details the
 * person chose are carried over only when unchanged (`carriedIdentifierIds`);
 * the contact email is always given, so its change is said instead, on the
 * new request's page, before it is sent.
 *
 * `null` too when this request follows none, when the earlier request kept
 * no record of what it disclosed (sent before records were kept), or when
 * that request can no longer be read. Capitals do not make two addresses
 * differ.
 */
export async function contactEmailSince(
  vault: ProfileVault,
  request: RequestRecord
): Promise<{ earlier: string; now: string } | null> {
  if (!request.parentRequestId) return null
  let parent: RequestRecord | null
  try {
    parent = await getRequest(vault, request.parentRequestId)
  } catch (error) {
    if (isSealedValueError(error)) return null
    throw error
  }
  const earlier = parent && recordedContactEmail(parent)
  if (!earlier) return null

  // A letter's list is sealed when it is written; a web-form draft gives the mailbox its guide shows now.
  const now =
    request.channel === 'web_form' && request.status === 'draft'
      ? (await webFormDisclosure(vault, request)).contactEmail
      : recordedContactEmail(request)
  if (!now || now.trim().toLowerCase() === earlier.trim().toLowerCase()) return null
  return { earlier, now }
}
