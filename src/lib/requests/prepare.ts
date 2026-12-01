/**
 * Preparing a request and marking it sent.
 *
 * Nothing here sends anything. The user sends the letter (or fills in the
 * broker's form) themselves and then says so.
 */
import 'server-only'
import { addDays, isIsoDate, oneYearBefore } from '@/lib/dates'
import {
  getContactMailbox,
  listProfileDetails,
  type EmailIdentifier,
} from '@/lib/db/repositories/identifiers'
import { getProfile, type Profile } from '@/lib/db/repositories/profiles'
import {
  createDraftOnce,
  findOpenDraft,
  getRequest,
  markRequestSent,
  refTokenExists,
  type RequestLetter,
} from '@/lib/db/repositories/requests'
import { formatPhone } from '@/lib/profile/phone'
import {
  getBroker,
  getRulePack,
  isVerified,
  letterChannels,
  regimeOf,
  webFormChannel,
  type BrokerEntry,
  type RulePack,
} from '@/lib/registry'
import type { UnlockedVault } from '@/lib/vault'
import { disclosedDetails } from './disclosed'
import { dueDate } from './due'
import { hasVisibleText } from './letter-text'
import { requestName } from './name'
import { checkRecipient } from './recipient'
import { generateRef } from './ref'
import { getTemplate, type LetterIdentifier } from './templates'

/**
 * The kinds of request the app prepares. A broker's entry may also list
 * `source`; the stop-marketing letter already asks for the source, so it
 * has no letter of its own.
 */
export const OFFERED_KINDS = ['stop_marketing', 'access', 'correction'] as const
export type OfferedKind = (typeof OFFERED_KINDS)[number]

export const REQUEST_CHANNELS = ['email', 'post', 'web_form'] as const
export type RequestChannel = (typeof REQUEST_CHANNELS)[number]

/**
 * The order channels are offered in, and so which one is chosen when the
 * person chooses none: email (a written record, at no cost), then the
 * broker's own web form, then post (slowest, and sometimes overseas).
 */
const CHANNEL_ORDER: readonly RequestChannel[] = ['email', 'web_form', 'post']

/** Stored as the template of a request that has no letter. */
export const WEB_FORM_TEMPLATE = { id: 'web-form', version: 1 } as const

/** The longest correction text a letter takes. */
export const CORRECTION_MAX_LENGTH = 4000

export interface KindOption {
  kind: OfferedKind
  /** For example `APP 12`. */
  legalBasis: string
  /** How this kind of request can reach the broker: email, then the web form, then post. Never empty. */
  channels: RequestChannel[]
}

function isOfferedKind(kind: string): kind is OfferedKind {
  return (OFFERED_KINDS as readonly string[]).includes(kind)
}

/**
 * What can be prepared for a broker under a rule pack: each kind the broker
 * honours that the app has a letter for, with the channels it can go by.
 * Empty for an entry nobody has checked.
 *
 * Every channel of the entry takes every kind the entry honours: a letter
 * by email or post, and the broker's own web form where it has one. So each
 * kind the Brokers page lists can be prepared by at least one channel.
 * Channels are listed in `CHANNEL_ORDER`.
 */
export function requestOptions(broker: BrokerEntry, rules: RulePack): KindOption[] {
  if (!isVerified(broker)) return []

  const offered = new Set<RequestChannel>(letterChannels(broker).map((channel) => channel.type))
  if (webFormChannel(broker)) offered.add('web_form')
  // The first one listed is what the prepare form has selected to begin with.
  const channels = CHANNEL_ORDER.filter((channel) => offered.has(channel))

  const options: KindOption[] = []
  for (const kind of OFFERED_KINDS) {
    if (!broker.honours.includes(kind)) continue
    const templateId = rules.templates[kind]
    const template = templateId ? getTemplate(templateId) : null
    if (!template) continue

    if (channels.length > 0) options.push({ kind, legalBasis: template.legalBasis, channels: [...channels] })
  }
  return options
}

export interface PrepareInput {
  brokerSlug: string
  /** One of `OFFERED_KINDS`. */
  kind: string
  /** Needed when the broker offers more than one channel for the kind. */
  channel?: string
  /**
   * IDs of the identifiers to disclose besides the name and the contact
   * email, which every request gives. IDs that are not the profile's are
   * ignored.
   */
  identifierIds?: readonly string[]
  /**
   * For a correction: what is wrong and what it should say. It goes into
   * the letter, or, for a web form, is kept for the person to copy across.
   */
  correction?: string
  /** The date to put on the letter, as `YYYY-MM-DD`: the person's own "today". */
  today: string
}

export type PrepareFailure =
  | 'no_profile'
  | 'unknown_broker'
  | 'unverified'
  | 'not_covered'
  | 'kind_not_offered'
  | 'channel_required'
  | 'channel_not_offered'
  | 'correction_required'
  | 'correction_too_long'

export type PrepareResult =
  | { ok: true; id: string; /** True when an open draft was found and nothing new was made. */ reopened: boolean }
  | { ok: false; reason: PrepareFailure }

function newRef(): string {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const ref = generateRef()
    if (!refTokenExists(ref)) return ref
  }
  throw new Error('Could not make a new reference code')
}

export { requestName } from './name'

/**
 * The details a request discloses, in the order letters list them: the
 * name, chosen former names, the contact email, chosen other emails, phone
 * numbers and addresses.
 */
async function disclosure(
  vault: UnlockedVault,
  profile: Profile,
  mailbox: EmailIdentifier,
  chosenIds: readonly string[]
): Promise<{ identifiers: LetterIdentifier[]; identifierIds: string[] }> {
  const chosen = new Set(chosenIds)
  const details = await listProfileDetails(vault, profile.id)
  const picked = <T extends { id: string }>(items: T[]): T[] =>
    items.filter((item) => chosen.has(item.id) && item.id !== mailbox.id)

  const formerNames = picked(details.formerNames)
  const otherEmails = picked(details.emails)
  const phones = picked(details.phones)
  const addresses = picked(details.addresses)

  return {
    identifiers: [
      { label: 'Name', value: requestName(profile) },
      ...formerNames.map((item) => ({ label: 'Former name', value: item.value })),
      { label: 'Email', value: mailbox.value },
      ...otherEmails.map((item) => ({ label: 'Other email', value: item.value })),
      ...phones.map((item) => ({ label: 'Phone', value: formatPhone(item.value) })),
      ...addresses.map((item) => ({ label: 'Address', value: item.value })),
    ],
    identifierIds: [mailbox.id, ...[...formerNames, ...otherEmails, ...phones, ...addresses].map((item) => item.id)],
  }
}

/**
 * Prepares one request from the saved profile to one broker and stores it
 * as a draft: a letter for the email or post channel, or a guided
 * submission of the broker's own web form.
 *
 * When the profile already has an open draft for the same broker and kind,
 * that draft is given back and nothing new is made.
 *
 * Where the request goes is read from the registry files in memory.
 */
export async function prepareRequest(vault: UnlockedVault, input: PrepareInput): Promise<PrepareResult> {
  const profile = await getProfile(vault)
  const mailbox = profile ? await getContactMailbox(vault, profile.id) : null
  if (!profile || !mailbox) return { ok: false, reason: 'no_profile' }

  const broker = getBroker(input.brokerSlug)
  if (!broker) return { ok: false, reason: 'unknown_broker' }
  if (!isVerified(broker)) return { ok: false, reason: 'unverified' }

  const regime = regimeOf(profile.jurisdiction)
  const rules = getRulePack(regime)
  if (!rules || !broker.jurisdictions.includes(regime)) return { ok: false, reason: 'not_covered' }

  const option = requestOptions(broker, rules).find((candidate) => candidate.kind === input.kind)
  if (!option || !isOfferedKind(input.kind)) return { ok: false, reason: 'kind_not_offered' }
  const kind = option.kind

  const existing = findOpenDraft(profile.id, broker.slug, kind)
  if (existing) return { ok: true, id: existing, reopened: true }

  let channelType: RequestChannel
  if (input.channel === undefined || input.channel === '') {
    if (option.channels.length !== 1) return { ok: false, reason: 'channel_required' }
    channelType = option.channels[0]
  } else {
    const asked = option.channels.find((candidate) => candidate === input.channel)
    if (!asked) return { ok: false, reason: 'channel_not_offered' }
    channelType = asked
  }

  const correction = (input.correction ?? '').replace(/\r\n?/g, '\n').trim()
  if (kind === 'correction') {
    if (correction.length === 0) return { ok: false, reason: 'correction_required' }
    if (correction.length > CORRECTION_MAX_LENGTH) return { ok: false, reason: 'correction_too_long' }
  }

  const { identifiers, identifierIds } = await disclosure(vault, profile, mailbox, input.identifierIds ?? [])
  const ref = newRef()
  const common = { profileId: profile.id, brokerSlug: broker.slug, kind, refToken: ref }

  if (channelType === 'web_form') {
    const form = webFormChannel(broker)
    if (!form) return { ok: false, reason: 'channel_not_offered' }
    const letter: RequestLetter = {
      recipient: { name: broker.name, formUrl: form.url },
      subject: '',
      body: '',
      ...(kind === 'correction' ? { correction } : {}),
      identifierIds,
      responseDays: rules.response_days,
    }
    const draft = await createDraftOnce(vault, {
      ...common,
      legalBasis: option.legalBasis,
      channel: 'web_form',
      templateId: WEB_FORM_TEMPLATE.id,
      templateVersion: WEB_FORM_TEMPLATE.version,
      letter,
    })
    return { ok: true, id: draft.id, reopened: !draft.created }
  }

  const channel = letterChannels(broker).find((candidate) => candidate.type === channelType)
  const templateId = rules.templates[kind]
  const template = templateId ? getTemplate(templateId) : null
  if (!channel || !template) return { ok: false, reason: 'channel_not_offered' }

  const recipientName = broker.legal_name ?? broker.name
  const { subject, body } = template.render({
    ref,
    date: input.today,
    recipientName,
    postalAddress: channel.type === 'post' ? channel.address : undefined,
    fullName: requestName(profile),
    contactEmail: mailbox.value,
    identifiers,
    responseDays: rules.response_days,
    correction: kind === 'correction' ? correction : undefined,
  })

  const letter: RequestLetter = {
    recipient:
      channel.type === 'post'
        ? { name: recipientName, postalAddress: channel.address }
        : { name: recipientName, email: channel.address },
    subject,
    body,
    templateBody: body,
    identifierIds,
    responseDays: rules.response_days,
  }

  const draft = await createDraftOnce(vault, {
    ...common,
    legalBasis: template.legalBasis,
    channel: channel.type,
    templateId: template.id,
    templateVersion: template.version,
    letter,
  })
  return { ok: true, id: draft.id, reopened: !draft.created }
}

export type MarkSentFailure =
  | 'not_found'
  | 'not_draft'
  | 'invalid_date'
  | 'future_date'
  | 'too_old'
  | 'empty_body'
  | 'broker_unverified'
  | 'channel_gone'

export type MarkSentResult = { ok: true } | { ok: false; reason: MarkSentFailure }

export interface Clock {
  /** The person's own date (see `clientToday`). The year back is counted from it. */
  today: string
  /** This machine's date. A sent date may be one day past it, and no more. */
  serverToday: string
}

/**
 * Records that the user has sent the letter, or submitted the broker's web
 * form, on `sentDate`. The due date is the sent date plus the response
 * time recorded with the request.
 *
 * The sent date may not be in the future, with one day's tolerance against
 * the server's date because the server may be in another time zone than
 * the person, and may not be more than a year in the past.
 *
 * A letter's wording, when given, is stored as it was sent and may not be
 * empty (white space and invisible characters do not count as wording).
 * A web-form request has no letter: any wording given is ignored.
 *
 * What the request discloses is sealed with it as it stands now, labels
 * and values, so the record does not follow later changes to the profile.
 *
 * A draft whose broker is no longer a checked entry of the registry, or
 * whose entry no longer gives the draft's channel, is refused: its address
 * is no longer one that was read from the company's own site. An address
 * that has only changed is not refused here; the page shows both.
 */
export async function markSent(
  vault: UnlockedVault,
  id: string,
  input: { sentDate: string; subject?: string; body?: string },
  clock: Clock
): Promise<MarkSentResult> {
  if (!isIsoDate(input.sentDate)) return { ok: false, reason: 'invalid_date' }
  if (input.sentDate > addDays(clock.serverToday, 1)) return { ok: false, reason: 'future_date' }
  if (input.sentDate < oneYearBefore(clock.today)) return { ok: false, reason: 'too_old' }

  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  if (request.status !== 'draft') return { ok: false, reason: 'not_draft' }

  const recipient = checkRecipient(request, getBroker(request.brokerSlug))
  if (recipient.state === 'unavailable') {
    return { ok: false, reason: recipient.reason === 'channel_gone' ? 'channel_gone' : 'broker_unverified' }
  }

  const hasLetter = request.channel !== 'web_form'
  if (hasLetter && input.body !== undefined && !hasVisibleText(input.body)) {
    return { ok: false, reason: 'empty_body' }
  }

  const done = await markRequestSent(vault, id, {
    sentAt: input.sentDate,
    dueAt: dueDate(input.sentDate, request.letter.responseDays),
    subject: hasLetter ? input.subject : undefined,
    body: hasLetter ? input.body : undefined,
    disclosed: (await disclosedDetails(vault, request)).list,
  })
  return done ? { ok: true } : { ok: false, reason: 'not_draft' }
}
