'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { clientToday, formatLongDate, todayIso } from '@/lib/dates'
import { discardDraft, getRequest } from '@/lib/db/repositories/requests'
import {
  REASON_MAX_LENGTH,
  discardComplaint,
  markComplaintSent,
  prepareComplaint,
  saveComplaintDraft,
  updateComplaintRecipient,
  type ComplaintSentFailure,
  type ComplaintTooEarly,
  type PrepareComplaintFailure,
} from '@/lib/requests/complaint'
import { hasVisibleText } from '@/lib/requests/letter-text'
import { DEVICE_DATE_MESSAGE } from '@/lib/requests/messages'
import {
  markSent,
  rewriteLetter,
  saveDraft,
  type Clock,
  type MarkSentFailure,
  type RewriteLetterFailure,
} from '@/lib/requests/prepare'
import { dismissRecheck, prepareAgain, type PrepareAgainResult } from '@/lib/requests/recheck'
import { updateRecipient, type UpdateRecipientResult } from '@/lib/requests/recipient'
import { OUTCOME_MAX_LENGTH, markLodged, saveOutcome, type LodgedFailure } from '@/lib/requests/regulator'
import {
  NOTE_MAX_LENGTH,
  correctSentDate,
  recordReply,
  type CorrectSentDateFailure,
  type ReplyFailure,
} from '@/lib/requests/replies'
import { CHANGED_ELSEWHERE, DETAILS_CHANGED, readDetailsStamp, readVersion } from '@/lib/requests/version'
import { requireProfileForAction } from '@/lib/profile/guard'

export interface LetterState {
  saved?: boolean
  error?: string
  /** Something the person should know about a change that was made. */
  note?: string
  /**
   * With `error`: the request changed somewhere else after the page read
   * it, and nothing was written. The page offers to reload.
   */
  stale?: boolean
  /** With `saved`: the request's new version, which the page's next write must carry. */
  version?: string
  /**
   * With `error`, from "Prepare a new request": the broker's own prepare
   * form, where the person can choose what the app could not repeat.
   */
  prepareHref?: string
}

/*
 * Every action here works on a request of the active person
 * (`requireProfileForAction`): the handle it passes on reads and writes
 * that person's rows only, so a request ID of anyone else in the vault is
 * answered like one that does not exist, and nothing is changed.
 */

/** What a write is answered with when the page that sent it had read an older request. */
const CHANGED: LetterState = { error: CHANGED_ELSEWHERE, stale: true }
/** The guided web-form page showed other details than the request would now record: it must be loaded again. */
const DETAILS: LetterState = { error: DETAILS_CHANGED, stale: true }

const idSchema = z.string().min(1).max(100)

const wordingSchema = z.object({
  id: idSchema,
  subject: z
    .string()
    .trim()
    .min(1, 'The subject is empty.')
    .max(300, 'The subject is too long.')
    .regex(/^[^\r\n]*$/, 'The subject must be a single line.')
    .refine(hasVisibleText, 'The subject is empty.'),
  body: z
    .string()
    .transform((value) => value.replace(/\r\n?/g, '\n'))
    .pipe(
      z
        .string()
        .max(20_000, 'The letter is too long.')
        // A letter of spaces, empty lines or characters that cannot be seen
        // (a zero-width space, a byte-order mark, a no-break space) is as
        // empty as one with nothing in it.
        .refine(hasVisibleText, 'The letter is empty.')
    ),
})

function readWording(formData: FormData) {
  return wordingSchema.safeParse({
    id: formData.get('id'),
    subject: formData.get('subject'),
    body: formData.get('body'),
  })
}

/**
 * The person's own date, sent with the form, and this machine's. `null`
 * when the two are more than a day apart.
 */
function readClock(formData: FormData): Clock | null {
  const serverToday = todayIso()
  const today = clientToday(formData.get('today'), serverToday)
  return today ? { today, serverToday } : null
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value : ''
}

const SENT_MESSAGES: Record<Exclude<MarkSentFailure, 'changed_elsewhere' | 'details_changed'>, string> = {
  not_found: 'That request no longer exists.',
  not_draft: 'This request has already been marked as sent.',
  invalid_date: 'Enter the date you sent it.',
  future_date: 'The sent date cannot be in the future.',
  too_old: 'The sent date cannot be more than a year ago.',
  empty_body: 'The letter is empty.',
  broker_unverified:
    'This broker is no longer a checked entry of the registry, so this draft cannot be recorded as sent. Discard it.',
  channel_gone:
    'The registry no longer gives this way of reaching the broker, so this draft cannot be recorded as sent. Discard it.',
}

const STALE_PAGE = 'Reload the page to see where this request stands now.'

/**
 * Dates on a request run forward. What the person is told when they give
 * a day before the latest thing already recorded on it.
 */
function beforeLatestMessage(earliest: string): string {
  return `The date cannot be before the latest thing already recorded on this request (${formatLongDate(earliest)}). The same day is fine.`
}

const REPLY_MESSAGES: Record<Exclude<ReplyFailure, 'before_latest'>, string> = {
  not_found: 'That request no longer exists.',
  draft: 'A reply can only be recorded on a request that has been sent.',
  not_allowed: `That cannot be recorded on this request as it stands. ${STALE_PAGE}`,
  invalid_date: 'Enter the date it happened.',
  future_date: 'The date cannot be in the future.',
  before_sent: 'The date cannot be before the request was sent.',
  note_too_long: `Keep the note to ${NOTE_MAX_LENGTH.toLocaleString('en-AU')} characters.`,
}

const CORRECT_DATE_MESSAGES: Record<CorrectSentDateFailure, string> = {
  not_found: 'That request no longer exists.',
  not_allowed: `The sent date can only be corrected on a sent request with nothing recorded since. ${STALE_PAGE}`,
  has_complaint: 'A complaint has been prepared for this request, and it quotes the sent date. Discard the complaint draft first.',
  invalid_date: 'Enter the date you sent it.',
  future_date: 'The sent date cannot be in the future.',
  too_old: 'The sent date cannot be more than a year ago.',
  unchanged: 'That is the sent date already recorded.',
}

const COMPLAINT_MESSAGES: Record<PrepareComplaintFailure, string> = {
  not_found: 'That request no longer exists.',
  not_offered: `A complaint can be prepared only for a request that is overdue or was refused, and only once. ${STALE_PAGE}`,
  no_template: 'This app has no complaint letter for this kind of request yet.',
  no_address:
    'The registry gives no email or postal address for a written complaint to this company. Look for one in its privacy policy.',
  recipient_unavailable:
    'The registry no longer gives a checked address for the way this request went, so this app cannot address a complaint. Look for an email or postal address for complaints in the company’s privacy policy.',
  no_details: 'The details this request disclosed can no longer be read, so the complaint cannot be written.',
  reason_required: 'Say why their response does not resolve your request.',
  reason_too_long: `Keep your reason to ${REASON_MAX_LENGTH.toLocaleString('en-AU')} characters.`,
}

const COMPLAINT_SENT_MESSAGES: Record<
  Exclude<ComplaintSentFailure, ComplaintTooEarly | 'changed_elsewhere'>,
  string
> = {
  not_found: 'That request no longer exists.',
  not_draft: 'This complaint has already been recorded as sent, or is no longer there.',
  not_allowed: `This request is finished, so its complaint cannot be recorded as sent. ${STALE_PAGE}`,
  stale:
    'A reply was recorded after this complaint was written, so what the complaint says about their response is out of date. It cannot be recorded as sent. Discard it and prepare a new one.',
  recipient_unavailable:
    'The registry no longer gives a checked address for this complaint, so it cannot be recorded as sent. Discard it.',
  invalid_date: 'Enter the date you sent it.',
  future_date: 'The sent date cannot be in the future.',
  empty_body: 'The complaint is empty.',
}

/** Why a complaint cannot have been sent as early as the day given, with the first day it can have been. */
const COMPLAINT_TOO_EARLY: Record<ComplaintTooEarly, (earliest: string) => string> = {
  before_overdue: (earliest) =>
    `The complaint cannot have been sent before ${formatLongDate(earliest)}: until then the organisation still had time to answer your request.`,
  before_refusal: (earliest) =>
    `The complaint cannot have been sent before the refusal it answers (${formatLongDate(earliest)}).`,
  before_latest: beforeLatestMessage,
}

const NOT_READY =
  'The complaint for the regulator can be prepared only once your complaint to the organisation has been sent and its reply is overdue or was a refusal.'

const LODGED_MESSAGES: Record<Exclude<LodgedFailure, 'before_latest'>, string> = {
  not_found: 'That request no longer exists.',
  not_ready: `${NOT_READY} ${STALE_PAGE}`,
  invalid_date: 'Enter the date you lodged it.',
  future_date: 'The date cannot be in the future.',
  before_complaint: 'The date cannot be before you sent your complaint to the organisation.',
}

/** The pages that show where a request stands. */
function revalidateRequest(id: string): void {
  revalidatePath(`/requests/${id}`)
  revalidatePath(`/requests/${id}/complaint`)
  revalidatePath(`/requests/${id}/regulator`)
  revalidatePath('/requests')
  revalidatePath('/dashboard')
}

const RECIPIENT_MESSAGES: Record<Extract<UpdateRecipientResult, { ok: false }>['reason'], string> = {
  not_found: 'That request no longer exists.',
  not_draft: 'This request has already been sent, so where it went cannot be changed.',
  unavailable: 'The registry has no checked address for this broker any more. Discard this draft.',
  nothing_to_update: 'This draft already has the details the registry gives.',
}

const COMPLAINT_RECIPIENT_MESSAGES: typeof RECIPIENT_MESSAGES = {
  not_found: 'That request no longer exists.',
  not_draft: 'This complaint has already been sent, or is no longer there, so where it goes cannot be changed.',
  unavailable: 'The registry has no checked address for this broker any more. Discard this complaint.',
  nothing_to_update: 'This complaint already has the details the registry gives.',
}

const REWRITE_MESSAGES: Record<RewriteLetterFailure, string> = {
  not_found: 'That request no longer exists.',
  not_draft: 'This request has already been sent, so its letter cannot be written again.',
  no_letter: 'This request goes through the broker’s web form: it has no letter.',
  unchanged: 'Your details are the ones this letter already carries. Nothing was changed.',
  no_profile: 'Your profile has no contact email, so the letter cannot be written. Add one on the Profile page.',
  no_template: 'This app no longer has the template that wrote this letter. Discard this draft and prepare the request again.',
  no_correction:
    'This letter cannot be written again from here: its correction text was not kept apart from the letter. Discard this draft and prepare the request again.',
}

/**
 * Saves the edited subject and body of a draft letter.
 *
 * Form fields: `id`, `subject`, `body`, and `version`, the draft as the
 * page read it. A page that read the draft before it was changed somewhere
 * else (another tab wrote the letter again, or saved it) saves nothing.
 */
export async function saveDraftAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the letter.' }
  const version = readVersion(formData)

  const { id, subject, body } = parsed.data
  const saved = await saveDraft(guard.vault, id, { subject, body }, version)
  if (!saved.ok) return saved.reason === 'changed_elsewhere' ? CHANGED : { error: 'This request can no longer be changed.' }

  revalidatePath(`/requests/${id}`)
  return { saved: true, version: saved.version }
}

/**
 * Records that the user has sent the letter themselves, with the wording as
 * it stands on screen, then shows the dashboard with the due date.
 *
 * Form fields: `id`, `subject`, `body`, `sentDate`, `today`, the browser's
 * own date, and `version`, the draft as the page read it: a page still
 * showing a letter that has since been replaced records nothing.
 */
export async function markSentAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the letter.' }
  const version = readVersion(formData)

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const { id, subject, body } = parsed.data
  const request = await getRequest(guard.vault, id)
  if (!request) return { error: SENT_MESSAGES.not_found }
  if (request.channel === 'web_form') {
    return { error: 'This request goes through the broker’s web form. Record it on the request’s own page.' }
  }

  const result = await markSent(
    guard.vault,
    id,
    { sentDate: text(formData.get('sentDate')), subject, body, version },
    clock
  )
  if (!result.ok) {
    if (result.reason === 'changed_elsewhere') return CHANGED
    // Only a web form's page shows details apart from a letter; a letter's record is sealed with the letter.
    if (result.reason === 'details_changed') return DETAILS
    return { error: SENT_MESSAGES[result.reason] }
  }

  revalidatePath('/dashboard')
  redirect('/dashboard')
}

/**
 * Records that the user has submitted the broker's own web form themselves,
 * then shows the dashboard with the due date. The app submits nothing.
 *
 * What is recorded as disclosed is the list of details the guided page
 * showed, which is what the person copied into the form. When the profile
 * was edited after the page was shown, so that the request would now
 * record other details, nothing is recorded and the page says to reload.
 *
 * Form fields: `id`, `sentDate`, `today`, the browser's own date,
 * `version`, the draft as the page read it, and `details`, the stamp of
 * the details the page showed.
 */
export async function markSubmittedAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: SENT_MESSAGES.not_found }
  const version = readVersion(formData)

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const request = await getRequest(guard.vault, id.data)
  if (!request) return { error: SENT_MESSAGES.not_found }
  if (request.channel !== 'web_form') {
    return { error: 'This request is a letter. Record it as sent on the request’s own page.' }
  }

  const result = await markSent(
    guard.vault,
    id.data,
    // Always the page's stamp, `''` when the form has none: the details are recorded only as a page showed them.
    { sentDate: text(formData.get('sentDate')), version, detailsShown: readDetailsStamp(formData) },
    clock
  )
  if (!result.ok) {
    if (result.reason === 'changed_elsewhere') return CHANGED
    if (result.reason === 'details_changed') return DETAILS
    return { error: SENT_MESSAGES[result.reason] }
  }

  revalidatePath('/dashboard')
  redirect('/dashboard')
}

/**
 * Removes a draft and its history for good, then shows the list. A request
 * that has been sent is a record and cannot be removed this way.
 */
export async function discardDraftAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success || !discardDraft(guard.vault, id.data)) {
    return { error: 'Only a draft can be discarded, and this is not one (or it is already gone).' }
  }

  revalidatePath('/dashboard')
  revalidatePath('/requests')
  redirect('/requests')
}

/**
 * "Use the current details": puts the address the registry gives now on a
 * draft that was prepared with an earlier one.
 *
 * Form fields: `id`.
 */
export async function updateRecipientAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: RECIPIENT_MESSAGES.not_found }

  const result = await updateRecipient(guard.vault, id.data)
  if (!result.ok) return { error: RECIPIENT_MESSAGES[result.reason] }

  revalidatePath(`/requests/${id.data}`)
  return {
    saved: true,
    ...(result.letterUpdated
      ? {}
      : { note: 'The letter’s own text still has the earlier address. Change it in the letter before you send it.' }),
  }
}

/**
 * "Write the letter again with my current details": for a draft letter
 * whose details the profile no longer gives. The letter, and the list of
 * what it discloses, are made again from the template; the wording the
 * person changed is lost (the page asks first).
 *
 * Form fields: `id`, and `today`, the browser's own date, which the new
 * letter carries.
 */
export async function rewriteLetterAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: REWRITE_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await rewriteLetter(guard.vault, id.data, clock)
  if (!result.ok) return { error: REWRITE_MESSAGES[result.reason] }

  revalidatePath(`/requests/${id.data}`)
  return { saved: true }
}

/**
 * Records one thing that happened to a sent request: a reply from the
 * broker, that the person has dealt with what it asked for, or that the
 * request is closed. Nothing is sent to anyone.
 *
 * Form fields: `id`, `kind` (a reply kind), `date`, `note` (optional), and
 * `today`, the browser's own date.
 */
export async function recordReplyAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: REPLY_MESSAGES.not_found }

  const kind = text(formData.get('kind'))
  if (kind.length === 0) return { error: 'Choose what happened.' }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await recordReply(
    guard.vault,
    id.data,
    { kind: kind.slice(0, 50), date: text(formData.get('date')), note: text(formData.get('note')) },
    clock
  )
  if (!result.ok) {
    return { error: result.reason === 'before_latest' ? beforeLatestMessage(result.earliest) : REPLY_MESSAGES[result.reason] }
  }

  revalidateRequest(id.data)
  return { saved: true }
}

/**
 * "Correct the sent date" on a sent request with nothing recorded since.
 *
 * Form fields: `id`, `sentDate`, and `today`, the browser's own date.
 */
export async function correctSentDateAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: CORRECT_DATE_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await correctSentDate(guard.vault, id.data, { sentDate: text(formData.get('sentDate')) }, clock)
  if (!result.ok) return { error: CORRECT_DATE_MESSAGES[result.reason] }

  revalidateRequest(id.data)
  return { saved: true }
}

/**
 * "Prepare a complaint to {broker}": writes the complaint to the
 * organisation for a request that is overdue or was refused, keeps it
 * with the request, and opens it. Nothing is sent.
 *
 * Form fields: `id`, `reason` (why the response does not resolve the
 * request; needed once the organisation has responded), and `today`, the
 * browser's own date, which decides what is overdue.
 */
export async function prepareComplaintAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: COMPLAINT_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await prepareComplaint(guard.vault, id.data, { reason: text(formData.get('reason')) }, clock)
  if (!result.ok) return { error: COMPLAINT_MESSAGES[result.reason] }

  revalidateRequest(id.data)
  redirect(`/requests/${id.data}/complaint`)
}

/**
 * "Use the current details" on a complaint that has not been sent: puts
 * the address the registry gives now on it.
 *
 * Form fields: `id`.
 */
export async function updateComplaintRecipientAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: COMPLAINT_RECIPIENT_MESSAGES.not_found }

  const result = await updateComplaintRecipient(guard.vault, id.data)
  if (!result.ok) return { error: COMPLAINT_RECIPIENT_MESSAGES[result.reason] }

  revalidateRequest(id.data)
  return {
    saved: true,
    ...(result.letterUpdated
      ? {}
      : { note: 'The complaint’s own text still has the earlier address. Change it in the complaint before you send it.' }),
  }
}

/**
 * Saves the edited subject and body of a complaint that has not been sent.
 *
 * Form fields: `id`, `subject`, `body`, and `version`, the request as the
 * page read it.
 */
export async function saveComplaintAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the complaint.' }
  const version = readVersion(formData)

  const { id, subject, body } = parsed.data
  const saved = await saveComplaintDraft(guard.vault, id, { subject, body }, version)
  if (!saved.ok) return saved.reason === 'changed_elsewhere' ? CHANGED : { error: 'This complaint can no longer be changed.' }

  revalidatePath(`/requests/${id}/complaint`)
  return { saved: true, version: saved.version }
}

/**
 * "I've sent the complaint": records the day the person sent it, with the
 * wording as it stands on screen, and shows the request with the
 * complaint's due date. The request's state does not change.
 *
 * Form fields: `id`, `subject`, `body`, `sentDate`, `today`, the browser's
 * own date, and `version`, the request as the page read it.
 */
export async function markComplaintSentAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the complaint.' }
  const version = readVersion(formData)

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const { id, subject, body } = parsed.data
  const result = await markComplaintSent(
    guard.vault,
    id,
    { sentDate: text(formData.get('sentDate')), subject, body, version },
    clock
  )
  if (!result.ok) {
    if (result.reason === 'changed_elsewhere') return CHANGED
    return {
      error:
        'earliest' in result ? COMPLAINT_TOO_EARLY[result.reason](result.earliest) : COMPLAINT_SENT_MESSAGES[result.reason],
    }
  }

  revalidateRequest(id)
  redirect(`/requests/${id}`)
}

/**
 * Throws away a complaint that has not been sent, and shows the request
 * again. The request itself and its history stay.
 */
export async function discardComplaintAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success || !(await discardComplaint(guard.vault, id.data))) {
    return { error: 'Only a complaint that has not been sent can be discarded, and this is not one.' }
  }

  revalidateRequest(id.data)
  redirect(`/requests/${id.data}`)
}

/**
 * Saves the outcome the person wants, in their own words, for the
 * regulator's complaint form. Emptied, it goes back to the default wording.
 *
 * Form fields: `id`, `outcome`, and `today`, the browser's own date.
 */
export async function saveOutcomeAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: LODGED_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await saveOutcome(guard.vault, id.data, text(formData.get('outcome')), clock)
  if (!result.ok) {
    return {
      error:
        result.reason === 'too_long'
          ? `Keep the outcome to ${OUTCOME_MAX_LENGTH.toLocaleString('en-AU')} characters.`
          : LODGED_MESSAGES[result.reason],
    }
  }

  revalidatePath(`/requests/${id.data}/regulator`)
  return { saved: true }
}

/**
 * "I've lodged it": records the day the person lodged their complaint
 * with the regulator themselves, and shows the request, now escalated.
 * The app lodges nothing.
 *
 * Form fields: `id`, `date`, and `today`, the browser's own date.
 */
export async function markLodgedAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: LODGED_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await markLodged(guard.vault, id.data, { date: text(formData.get('date')) }, clock)
  if (!result.ok) {
    return { error: result.reason === 'before_latest' ? beforeLatestMessage(result.earliest) : LODGED_MESSAGES[result.reason] }
  }

  revalidateRequest(id.data)
  redirect(`/requests/${id.data}`)
}

const NO_REMINDER = `There is no reminder to answer on this request any more. ${STALE_PAGE}`

const PREPARE_AGAIN_MESSAGES: Record<Exclude<Extract<PrepareAgainResult, { ok: false }>['reason'], 'not_found' | 'not_due'>, string> = {
  not_offered:
    'The registry no longer offers this kind of request to this broker the way the earlier one went, so this app has not written a new one.',
  no_correction:
    'What this correction asked for was not kept apart from its letter, so it cannot be written again from here. No new request was written.',
  no_profile: 'Your profile has no contact email, so the request cannot be written. Add one on the Profile page.',
}

/**
 * "Prepare a new request", from the reminder to check a broker again: makes
 * a normal draft for the same broker, kind and channel as the request that
 * is done, linked to it, and opens it. Nothing is sent. The reminder does
 * not return.
 *
 * When the entry no longer offers that kind by that channel (or the old
 * request cannot be repeated as it was), nothing is made, the answer says
 * so, and it carries the address of the broker's prepare form.
 *
 * Form fields: `id` (the request that is done), and `today`, the browser's
 * own date, which decides whether the reminder is due.
 */
export async function prepareAgainAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: SENT_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await prepareAgain(guard.vault, id.data, clock)
  if (!result.ok) {
    if (!('brokerSlug' in result)) {
      return { error: result.reason === 'not_found' ? SENT_MESSAGES.not_found : NO_REMINDER }
    }
    return {
      error: result.brokerSlug
        ? `${PREPARE_AGAIN_MESSAGES[result.reason]} You can prepare one yourself, and choose what it asks for and how it goes.`
        : PREPARE_AGAIN_MESSAGES[result.reason],
      ...(result.brokerSlug ? { prepareHref: `/brokers/${result.brokerSlug}/prepare` } : {}),
    }
  }

  revalidateRequest(id.data)
  redirect(`/requests/${result.id}`)
}

/**
 * "Not needed", on the reminder to check a broker again: records that on
 * the request, which stays done. The reminder does not return.
 *
 * Form fields: `id`, and `today`, the browser's own date.
 */
export async function dismissRecheckAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireProfileForAction(formData)
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: SENT_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const result = await dismissRecheck(guard.vault, id.data, clock)
  if (!result.ok) return { error: result.reason === 'not_found' ? SENT_MESSAGES.not_found : NO_REMINDER }

  revalidateRequest(id.data)
  return { saved: true }
}
