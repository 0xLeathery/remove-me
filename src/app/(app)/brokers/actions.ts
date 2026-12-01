'use server'

import { redirect } from 'next/navigation'
import { todayIso } from '@/lib/dates'
import { prepareRequest, type PrepareFailure } from '@/lib/requests/prepare'
import { requireUnlockedForAction } from '@/lib/vault'

export interface PrepareState {
  error?: string
}

const MESSAGES: Record<PrepareFailure, string> = {
  no_profile: 'Save your profile first: the letter needs your name and contact email.',
  unknown_broker: 'That broker is not in the registry.',
  not_covered: 'There is no letter yet for where your profile says you live and this broker.',
  no_letter_channel: 'This broker takes requests only through its own web form.',
  no_template: 'There is no letter for this broker yet.',
}

/** Drafts the letter to one broker and opens it. Nothing is sent. */
export async function prepareRequestAction(_previous: PrepareState, formData: FormData): Promise<PrepareState> {
  const guard = await requireUnlockedForAction()
  if (!guard.ok) return { error: guard.error }

  const slug = formData.get('slug')
  if (typeof slug !== 'string' || slug.length === 0) return { error: MESSAGES.unknown_broker }

  const result = await prepareRequest(guard.vault, slug, todayIso())
  if (!result.ok) return { error: MESSAGES[result.reason] }

  redirect(`/requests/${result.id}`)
}
