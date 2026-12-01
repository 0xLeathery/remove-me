'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { clientToday, formatLongDate, todayIso } from '@/lib/dates'
import { discardDraft, getRequest, saveDraftLetter } from '@/lib/db/repositories/requests'
import {
  REASON_MAX_LENGTH,
  discardComplaint,
  markComplaintSent,
  prepareComplaint,
  saveComplaintDraft,
  type ComplaintSentFailure,
  type ComplaintTooEarly,
  type PrepareComplaintFailure,
} from '@/lib/requests/complaint'
import { hasVisibleText } from '@/lib/requests/letter-text'
import { DEVICE_DATE_MESSAGE } from '@/lib/requests/messages'
import {
  markSent,
  rewriteLetter,
  type Clock,
  type MarkSentFailure,
  type RewriteLetterFailure,
} from '@/lib/requests/prepare'
import { updateRecipient, type UpdateRecipientResult } from '@/lib/requests/recipient'
import { OUTCOME_MAX_LENGTH, markLodged, saveOutcome, type LodgedFailure } from '@/lib/requests/regulator'
import {
  NOTE_MAX_LENGTH,
  correctSentDate,
  recordReply,
  type CorrectSentDateFailure,
  type ReplyFailure,
} from '@/lib/requests/replies'
import { requireUnlockedForAction } from '@/lib/vault'

export interface LetterState {
  saved?: boolean
  error?: string
  /** Something the person should know about a change that was made. */
  note?: string
}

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

const SENT_MESSAGES: Record<MarkSentFailure, string> = {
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
  no_details: 'The details this request disclosed can no longer be read, so the complaint cannot be written.',
  reason_required: 'Say why their response does not resolve your request.',
  reason_too_long: `Keep your reason to ${REASON_MAX_LENGTH.toLocaleString('en-AU')} characters.`,
}

const COMPLAINT_SENT_MESSAGES: Record<Exclude<ComplaintSentFailure, ComplaintTooEarly>, string> = {
  not_found: 'That request no longer exists.',
  not_draft: 'This complaint has already been recorded as sent, or is no longer there.',
  not_allowed: `This request is finished, so its complaint cannot be recorded as sent. ${STALE_PAGE}`,
  stale:
    'A reply was recorded after this complaint was written, and the complaint says that no response came. It cannot be recorded as sent. Discard it and prepare a new one.',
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

/** Saves the edited subject and body of a draft letter. */
export async function saveDraftAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the letter.' }

  const { id, subject, body } = parsed.data
  const saved = await saveDraftLetter(guard.vault, id, { subject, body })
  if (!saved) return { error: 'This request can no longer be changed.' }

  revalidatePath(`/requests/${id}`)
  return { saved: true }
}

/**
 * Records that the user has sent the letter themselves, with the wording as
 * it stands on screen, then shows the dashboard with the due date.
 *
 * Form fields: `id`, `subject`, `body`, `sentDate`, and `today`, the
 * browser's own date.
 */
export async function markSentAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the letter.' }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const { id, subject, body } = parsed.data
  const request = await getRequest(guard.vault, id)
  if (!request) return { error: SENT_MESSAGES.not_found }
  if (request.channel === 'web_form') {
    return { error: 'This request goes through the broker’s web form. Record it on the request’s own page.' }
  }

  const result = await markSent(guard.vault, id, { sentDate: text(formData.get('sentDate')), subject, body }, clock)
  if (!result.ok) return { error: SENT_MESSAGES[result.reason] }

  revalidatePath('/dashboard')
  redirect('/dashboard')
}

/**
 * Records that the user has submitted the broker's own web form themselves,
 * then shows the dashboard with the due date. The app submits nothing.
 *
 * Form fields: `id`, `sentDate`, and `today`, the browser's own date.
 */
export async function markSubmittedAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success) return { error: SENT_MESSAGES.not_found }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const request = await getRequest(guard.vault, id.data)
  if (!request) return { error: SENT_MESSAGES.not_found }
  if (request.channel !== 'web_form') {
    return { error: 'This request is a letter. Record it as sent on the request’s own page.' }
  }

  const result = await markSent(guard.vault, id.data, { sentDate: text(formData.get('sentDate')) }, clock)
  if (!result.ok) return { error: SENT_MESSAGES[result.reason] }

  revalidatePath('/dashboard')
  redirect('/dashboard')
}

/**
 * Removes a draft and its history for good, then shows the list. A request
 * that has been sent is a record and cannot be removed this way.
 */
export async function discardDraftAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const id = idSchema.safeParse(formData.get('id'))
  if (!id.success || !discardDraft(id.data)) {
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
  const guard = await requireUnlockedForAction()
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
  const guard = await requireUnlockedForAction()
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
  const guard = await requireUnlockedForAction()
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
  const guard = await requireUnlockedForAction()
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
  const guard = await requireUnlockedForAction()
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

/** Saves the edited subject and body of a complaint that has not been sent. */
export async function saveComplaintAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the complaint.' }

  const { id, subject, body } = parsed.data
  const saved = await saveComplaintDraft(guard.vault, id, { subject, body })
  if (!saved) return { error: 'This complaint can no longer be changed.' }

  revalidatePath(`/requests/${id}/complaint`)
  return { saved: true }
}

/**
 * "I've sent the complaint": records the day the person sent it, with the
 * wording as it stands on screen, and shows the request with the
 * complaint's due date. The request's state does not change.
 *
 * Form fields: `id`, `subject`, `body`, `sentDate`, and `today`, the
 * browser's own date.
 */
export async function markComplaintSentAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the complaint.' }

  const clock = readClock(formData)
  if (!clock) return { error: DEVICE_DATE_MESSAGE }

  const { id, subject, body } = parsed.data
  const result = await markComplaintSent(
    guard.vault,
    id,
    { sentDate: text(formData.get('sentDate')), subject, body },
    clock
  )
  if (!result.ok) {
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
  const guard = await requireUnlockedForAction()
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
  const guard = await requireUnlockedForAction()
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
  const guard = await requireUnlockedForAction()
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
