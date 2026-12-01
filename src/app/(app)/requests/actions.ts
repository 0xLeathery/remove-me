'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { todayIso } from '@/lib/dates'
import { saveDraftLetter } from '@/lib/db/repositories/requests'
import { markSent, type MarkSentFailure } from '@/lib/requests/prepare'
import { requireUnlockedForAction } from '@/lib/vault'

export interface LetterState {
  saved?: boolean
  error?: string
}

const wordingSchema = z.object({
  id: z.string().min(1).max(100),
  subject: z
    .string()
    .trim()
    .min(1, 'The subject is empty.')
    .max(300, 'The subject is too long.')
    .regex(/^[^\r\n]*$/, 'The subject must be a single line.'),
  body: z
    .string()
    .transform((value) => value.replace(/\r\n?/g, '\n'))
    .pipe(z.string().min(1, 'The letter is empty.').max(20_000, 'The letter is too long.')),
})

function readWording(formData: FormData) {
  return wordingSchema.safeParse({
    id: formData.get('id'),
    subject: formData.get('subject'),
    body: formData.get('body'),
  })
}

const SENT_MESSAGES: Record<MarkSentFailure, string> = {
  not_found: 'That request no longer exists.',
  not_draft: 'This request has already been marked as sent.',
  invalid_date: 'Enter the date you sent it.',
  future_date: 'The sent date cannot be in the future.',
}

/** Saves the edited subject and body of a draft. */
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
 */
export async function markSentAction(_previous: LetterState, formData: FormData): Promise<LetterState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const parsed = readWording(formData)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the letter.' }

  const sentDate = formData.get('sentDate')
  const { id, subject, body } = parsed.data
  const result = await markSent(
    guard.vault,
    id,
    { sentDate: typeof sentDate === 'string' ? sentDate : '', subject, body },
    todayIso()
  )
  if (!result.ok) return { error: SENT_MESSAGES[result.reason] }

  revalidatePath('/dashboard')
  redirect('/dashboard')
}
