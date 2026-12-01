/**
 * Whether a draft still goes where the registry says.
 *
 * A draft records its recipient when it is prepared. The registry can
 * change afterwards: an address is corrected, a channel is withdrawn, an
 * entry leaves or is no longer verified. A draft must not quietly keep an
 * address that is no longer one read from the company's own site.
 *
 * Only a draft is checked. A request that has been sent went where it went.
 */
import 'server-only'
import { changeRequest, getRequest, type RequestLetter } from '@/lib/db/repositories/requests'
import { channelTakes, getBroker, isVerified, offeredChannels, type BrokerEntry } from '@/lib/registry'
import type { ProfileVault } from '@/lib/profile/scope'
import { recipientBlock } from './templates/layout'

export type RecipientCheck =
  | { state: 'current' }
  | {
      /** The entry gives another address than the draft holds. */
      state: 'changed'
      what: 'email address' | 'postal address' | 'form link'
      stored: string
      current: string
    }
  | {
      /**
       * Nothing can be sent with this draft: the broker has left the
       * registry, its entry is no longer verified, or the entry no longer
       * gives this draft's channel.
       */
      state: 'unavailable'
      reason: 'removed' | 'unverified' | 'channel_gone'
    }

/** An address as lines without stray spaces, so spacing alone is not a change. */
function tidy(address: string): string {
  return address
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n')
}

/** What is checked: a draft request, or a complaint that has not been sent, with its channel and recipient. */
export interface Addressed {
  channel: string
  /**
   * The kind of request, for a request: it is held to the channels of the
   * entry that take that kind (`kinds`), and a form draft to the one form
   * for that kind. Left out for a complaint, which is not a request of a
   * kind: any channel of its type counts.
   */
  kind?: string
  letter: { recipient: RequestLetter['recipient'] }
}

export function checkRecipient(request: Addressed, broker: BrokerEntry | null): RecipientCheck {
  if (!broker) return { state: 'unavailable', reason: 'removed' }
  if (!isVerified(broker)) return { state: 'unavailable', reason: 'unverified' }

  const { recipient } = request.letter
  const { kind } = request
  // A channel that no longer takes this kind of request is as good as gone for it.
  const channels = offeredChannels(broker).filter((channel) => kind === undefined || channelTakes(channel, kind))

  if (request.channel === 'email') {
    const offered = channels.filter((channel) => channel.type === 'email').map((channel) => channel.address)
    if (offered.length === 0) return { state: 'unavailable', reason: 'channel_gone' }
    const stored = recipient.email ?? ''
    if (offered.includes(stored)) return { state: 'current' }
    return { state: 'changed', what: 'email address', stored, current: offered[0] }
  }

  if (request.channel === 'post') {
    const offered = channels.filter((channel) => channel.type === 'post').map((channel) => channel.address)
    if (offered.length === 0) return { state: 'unavailable', reason: 'channel_gone' }
    const stored = recipient.postalAddress ?? ''
    if (offered.some((address) => tidy(address) === tidy(stored))) return { state: 'current' }
    return { state: 'changed', what: 'postal address', stored: tidy(stored), current: tidy(offered[0]) }
  }

  const offered = channels.filter((channel) => channel.type === 'web_form').map((channel) => channel.url)
  if (offered.length === 0) return { state: 'unavailable', reason: 'channel_gone' }
  const stored = recipient.formUrl ?? ''
  if (offered.includes(stored)) return { state: 'current' }
  return { state: 'changed', what: 'form link', stored, current: offered[0] }
}

export type UpdateRecipientResult =
  | {
      ok: true
      /**
       * False when the letter is for the post and its text no longer holds
       * the old address where the template put it (the person has edited
       * it): the record now has the new address, the text does not.
       */
      letterUpdated: boolean
    }
  | { ok: false; reason: 'not_found' | 'not_draft' | 'unavailable' | 'nothing_to_update' }

/** The top of a letter for the post, down to the salutation. */
function addressedTo(name: string, postalAddress: string): string {
  return `${recipientBlock(name, postalAddress).join('\n')}\n\nDear`
}

/**
 * A letter for the post with the address at its top replaced, or `null`
 * when the text no longer holds the old address where the template wrote
 * it (the person has changed that part).
 */
export function readdressed(body: string, name: string, from: string, to: string): string | null {
  const before = addressedTo(name, from)
  return body.includes(before) ? body.replace(before, addressedTo(name, to)) : null
}

/**
 * "Use the current details": puts the address the registry entry gives now
 * on a draft. For a letter for the post the address is also replaced at
 * the top of the letter, where the template wrote it.
 */
export async function updateRecipient(vault: ProfileVault, id: string): Promise<UpdateRecipientResult> {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  if (request.status !== 'draft') return { ok: false, reason: 'not_draft' }

  const check = checkRecipient(request, getBroker(request.brokerSlug))
  if (check.state === 'unavailable') return { ok: false, reason: 'unavailable' }
  if (check.state === 'current') return { ok: false, reason: 'nothing_to_update' }

  const letter: RequestLetter = { ...request.letter, recipient: { ...request.letter.recipient } }
  let letterUpdated = true

  if (check.what === 'email address') {
    letter.recipient.email = check.current
  } else if (check.what === 'form link') {
    letter.recipient.formUrl = check.current
  } else {
    const { name } = letter.recipient
    const from = request.letter.recipient.postalAddress ?? ''
    letter.recipient.postalAddress = check.current
    const body = readdressed(letter.body, name, from, check.current)
    if (body === null) {
      letterUpdated = false
    } else {
      letter.body = body
      if (letter.templateBody !== undefined) {
        letter.templateBody = readdressed(letter.templateBody, name, from, check.current) ?? letter.templateBody
      }
    }
  }

  const done = await changeRequest(vault, request, { letter })
  return done ? { ok: true, letterUpdated } : { ok: false, reason: 'not_draft' }
}
