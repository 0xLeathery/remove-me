'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { clientToday, todayIso } from '@/lib/dates'
import { discardDraft, getRequest, saveDraftLetter } from '@/lib/db/repositories/requests'
import { DEVICE_DATE_MESSAGE } from '@/lib/requests/messages'
import { markSent, type Clock, type MarkSentFailure } from '@/lib/requests/prepare'
import { updateRecipient, type UpdateRecipientResult } from '@/lib/requests/recipient'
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
    .regex(/^[^\r\n]*$/, 'The subject must be a single line.'),
  body: z
    .string()
    .transform((value) => value.replace(/\r\n?/g, '\n'))
    .pipe(
      z
        .string()
        .max(20_000, 'The letter is too long.')
        // A letter of spaces and empty lines is as empty as one with nothing in it.
        .refine((value) => value.trim().length > 0, 'The letter is empty.')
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

const REPLY_MESSAGES: Record<ReplyFailure, string> = {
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

/** The pages that show where a request stands. */
function revalidateRequest(id: string): void {
  revalidatePath(`/requests/${id}`)
  revalidatePath('/requests')
  revalidatePath('/dashboard')
}

const RECIPIENT_MESSAGES: Record<Extract<UpdateRecipientResult, { ok: false }>['reason'], string> = {
  not_found: 'That request no longer exists.',
  not_draft: 'This request has already been sent, so where it went cannot be changed.',
  unavailable: 'The registry has no checked address for this broker any more. Discard this draft.',
  nothing_to_update: 'This draft already has the details the registry gives.',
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
  if (!result.ok) return { error: REPLY_MESSAGES[result.reason] }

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
