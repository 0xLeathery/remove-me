/**
 * Preparing a request and marking it sent.
 *
 * Nothing here sends anything. The user sends the letter themselves and
 * then says so.
 */
import 'server-only'
import { addDays, isIsoDate } from '@/lib/dates'
import { getContactMailbox } from '@/lib/db/repositories/identifiers'
import { getProfile } from '@/lib/db/repositories/profiles'
import {
  createRequest,
  getRequest,
  markRequestSent,
  refTokenExists,
  type RequestLetter,
} from '@/lib/db/repositories/requests'
import { getBroker, getRulePack, letterChannel } from '@/lib/registry'
import type { UnlockedVault } from '@/lib/vault'
import { dueDate } from './due'
import { generateRef } from './ref'
import { getTemplate } from './templates'

export type PrepareFailure =
  | 'no_profile'
  | 'unknown_broker'
  | 'not_covered'
  | 'no_letter_channel'
  | 'no_template'

export type PrepareResult = { ok: true; id: string } | { ok: false; reason: PrepareFailure }

function newRef(): string {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const ref = generateRef()
    if (!refTokenExists(ref)) return ref
  }
  throw new Error('Could not make a new reference code')
}

/** The legal regime of a jurisdiction: `AU-QLD` → `AU`. */
function regimeOf(jurisdiction: string): string {
  return jurisdiction.split('-')[0]
}

/**
 * Drafts the stop-marketing letter from the saved profile to one broker and
 * stores it as a draft request.
 *
 * @param today the date to put on the letter, as `YYYY-MM-DD`
 */
export async function prepareRequest(
  vault: UnlockedVault,
  brokerSlug: string,
  today: string
): Promise<PrepareResult> {
  const profile = await getProfile(vault)
  const mailbox = profile ? await getContactMailbox(vault, profile.id) : null
  if (!profile || !mailbox) return { ok: false, reason: 'no_profile' }

  const broker = getBroker(brokerSlug)
  if (!broker) return { ok: false, reason: 'unknown_broker' }

  const regime = regimeOf(profile.jurisdiction)
  const rules = getRulePack(regime)
  if (!rules || !broker.jurisdictions.includes(regime)) return { ok: false, reason: 'not_covered' }

  const channel = letterChannel(broker)
  if (!channel) return { ok: false, reason: 'no_letter_channel' }

  const kind = 'stop_marketing' as const
  const templateId = rules.templates[kind]
  const template = templateId ? getTemplate(templateId) : null
  if (!template || !broker.honours.includes(kind)) return { ok: false, reason: 'no_template' }

  const ref = newRef()
  const recipientName = broker.legal_name ?? broker.name
  const { subject, body } = template.render({
    ref,
    date: today,
    recipientName,
    postalAddress: channel.type === 'post' ? channel.address : undefined,
    fullName: `${profile.firstName} ${profile.lastName}`,
    contactEmail: mailbox.value,
    responseDays: rules.response_days,
  })

  const letter: RequestLetter = {
    recipient:
      channel.type === 'post'
        ? { name: recipientName, postalAddress: channel.address }
        : { name: recipientName, email: channel.address },
    subject,
    body,
    // The name is on the profile row; the email is the only identifier row disclosed.
    identifierIds: [mailbox.id],
    responseDays: rules.response_days,
  }

  const request = await createRequest(vault, {
    profileId: profile.id,
    brokerSlug: broker.slug,
    kind,
    legalBasis: template.legalBasis,
    channel: channel.type,
    refToken: ref,
    templateId: template.id,
    templateVersion: template.version,
    letter,
  })
  return { ok: true, id: request.id }
}

export type MarkSentFailure = 'not_found' | 'not_draft' | 'invalid_date' | 'future_date'

export type MarkSentResult = { ok: true } | { ok: false; reason: MarkSentFailure }

/**
 * Records that the user has sent the letter on `sentDate`. The due date is
 * the sent date plus the response time the letter states.
 *
 * @param today the current date as `YYYY-MM-DD`. A sent date up to one day
 *   later is accepted, because the server's clock may be in another time
 *   zone than the person.
 */
export async function markSent(
  vault: UnlockedVault,
  id: string,
  input: { sentDate: string; subject?: string; body?: string },
  today: string
): Promise<MarkSentResult> {
  if (!isIsoDate(input.sentDate)) return { ok: false, reason: 'invalid_date' }
  if (input.sentDate > addDays(today, 1)) return { ok: false, reason: 'future_date' }

  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  if (request.status !== 'draft') return { ok: false, reason: 'not_draft' }

  const done = await markRequestSent(vault, id, {
    sentAt: input.sentDate,
    dueAt: dueDate(input.sentDate, request.letter.responseDays),
    subject: input.subject,
    body: input.body,
  })
  return done ? { ok: true } : { ok: false, reason: 'not_draft' }
}
