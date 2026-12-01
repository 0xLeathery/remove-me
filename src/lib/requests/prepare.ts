/**
 * Preparing a request and marking it sent.
 *
 * Nothing here sends anything. The user sends the letter (or fills in the
 * broker's form) themselves and then says so.
 */
import 'server-only'
import { addDays, isIsoDate, oneYearBefore } from '@/lib/dates'
import { getContactMailbox } from '@/lib/db/repositories/identifiers'
import { getProfileById } from '@/lib/db/repositories/profiles'
import {
  changeRequest,
  createDraftOnce,
  findOpenDraft,
  getRequest,
  markRequestSent,
  refTokenExists,
  saveDraftLetter,
  type FollowedRequest,
  type RequestLetter,
} from '@/lib/db/repositories/requests'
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
import type { ProfileVault } from '@/lib/profile/scope'
import { stillDisclosed } from './as-sent'
import { checkLetterDetails, currentLetterDisclosure, detailsStamp, letterDisclosure, webFormDisclosure } from './disclosed'
import { dueDate } from './due'
import { hasVisibleText } from './letter-text'
import { CORRECTION_MAX_LENGTH } from './limits'
import { checkRecipient } from './recipient'
import { generateRef } from './ref'
import { getTemplate, getTemplateVersion } from './templates'
import { sameVersion } from './version'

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
 * A kind is offered by the channels that take it: a letter by email or
 * post, and the broker's own web form for that kind. A channel of the
 * entry that names the kinds it takes (`kinds`) is offered for those kinds
 * only; one that names none takes every kind the entry honours. The
 * registry check makes sure every honoured kind is taken by some channel,
 * so each kind the Brokers page lists can be prepared. Channels are listed
 * in `CHANNEL_ORDER`.
 */
export function requestOptions(broker: BrokerEntry, rules: RulePack): KindOption[] {
  if (!isVerified(broker)) return []

  const options: KindOption[] = []
  for (const kind of OFFERED_KINDS) {
    if (!broker.honours.includes(kind)) continue
    const templateId = rules.templates[kind]
    const template = templateId ? getTemplate(templateId) : null
    if (!template) continue

    const offered = new Set<RequestChannel>(letterChannels(broker, kind).map((channel) => channel.type))
    if (webFormChannel(broker, kind)) offered.add('web_form')
    // The first one listed is what the prepare form has selected to begin with.
    const channels = CHANNEL_ORDER.filter((channel) => offered.has(channel))
    if (channels.length > 0) options.push({ kind, legalBasis: template.legalBasis, channels })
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
   * email, which every request gives. IDs that are not this profile's
   * (another person's of the same vault included) are ignored.
   */
  identifierIds?: readonly string[]
  /**
   * For a correction: what is wrong and what it should say. It goes into
   * the letter, or, for a web form, is kept for the person to copy across.
   */
  correction?: string
  /** The date to put on the letter, as `YYYY-MM-DD`: the person's own "today". */
  today: string
  /**
   * The earlier request this one is prepared from (a reminder to check the
   * broker again): the new draft is linked to it, and it gets the event,
   * in the transaction that makes the draft (`createDraftOnce`). Only
   * `src/lib/requests/recheck.ts` gives one.
   */
  follows?: FollowedRequest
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
 * Prepares one request from the profile the handle is for to one broker and stores it
 * as a draft: a letter for the email or post channel, or a guided
 * submission of the broker's own web form.
 *
 * A letter is sealed together with the list of details it carries
 * (`letter.disclosed`): the same labels and values the template was given.
 * That list is the record of what the request disclosed; recording the
 * letter as sent does not read the profile again. A web form has no letter
 * and no list yet: the person copies the values when they submit it.
 *
 * When the profile already has an open draft for the same broker and kind,
 * that draft is given back and nothing new is made.
 *
 * @throws FollowedRequestChangedError with `input.follows`, when that
 *   request has changed since it was read
 *
 * Where the request goes is read from the registry files in memory.
 */
export async function prepareRequest(vault: ProfileVault, input: PrepareInput): Promise<PrepareResult> {
  const profile = await getProfileById(vault, vault.profileId)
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

  const existing = findOpenDraft(vault, broker.slug, kind)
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

  const { identifiers, identifierIds, fullName, contactEmail } = await letterDisclosure(
    vault,
    profile,
    mailbox,
    input.identifierIds ?? []
  )
  const ref = newRef()
  const common = { brokerSlug: broker.slug, kind, refToken: ref }

  if (channelType === 'web_form') {
    // The form for this kind of request: an entry may have one for each.
    const form = webFormChannel(broker, kind)
    if (!form) return { ok: false, reason: 'channel_not_offered' }
    const letter: RequestLetter = {
      recipient: { name: broker.name, formUrl: form.url },
      subject: '',
      body: '',
      ...(kind === 'correction' ? { correction } : {}),
      identifierIds,
      responseDays: rules.response_days,
    }
    const draft = await createDraftOnce(
      vault,
      {
        ...common,
        legalBasis: option.legalBasis,
        channel: 'web_form',
        templateId: WEB_FORM_TEMPLATE.id,
        templateVersion: WEB_FORM_TEMPLATE.version,
        letter,
      },
      input.follows
    )
    return { ok: true, id: draft.id, reopened: !draft.created }
  }

  const channel = letterChannels(broker, kind).find((candidate) => candidate.type === channelType)
  const templateId = rules.templates[kind]
  const template = templateId ? getTemplate(templateId) : null
  if (!channel || !template) return { ok: false, reason: 'channel_not_offered' }

  const recipientName = broker.legal_name ?? broker.name
  const { subject, body } = template.render({
    ref,
    date: input.today,
    recipientName,
    postalAddress: channel.type === 'post' ? channel.address : undefined,
    fullName,
    contactEmail,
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
    // Kept beside the letter too, so the letter can be written again from the template.
    ...(kind === 'correction' ? { correction } : {}),
    identifierIds,
    responseDays: rules.response_days,
    // What the template was given, and so what the letter carries.
    disclosed: identifiers,
  }

  const draft = await createDraftOnce(
    vault,
    {
      ...common,
      legalBasis: template.legalBasis,
      channel: channel.type,
      templateId: template.id,
      templateVersion: template.version,
      letter,
    },
    input.follows
  )
  return { ok: true, id: draft.id, reopened: !draft.created }
}

export type SaveDraftResult =
  | { ok: true; /** The draft's new version, for the page's next write. */ version: string }
  | { ok: false; reason: 'not_found' | 'not_draft' | 'changed_elsewhere' }

/**
 * Replaces the subject and body of a draft letter.
 *
 * @param version the draft as the page read it (`src/lib/requests/version.ts`).
 *   When the draft has changed since (the letter was written again, saved
 *   or given a new address in another tab) nothing is written.
 */
export async function saveDraft(
  vault: ProfileVault,
  id: string,
  wording: { subject: string; body: string },
  version?: string
): Promise<SaveDraftResult> {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  if (request.status !== 'draft' || request.channel === 'web_form') return { ok: false, reason: 'not_draft' }
  if (!sameVersion(request, version)) return { ok: false, reason: 'changed_elsewhere' }

  const saved = await saveDraftLetter(vault, request, wording)
  return saved ? { ok: true, version: saved } : { ok: false, reason: 'changed_elsewhere' }
}

export type MarkSentFailure =
  | 'not_found'
  | 'not_draft'
  /** The draft changed after the page that sends this read it. */
  | 'changed_elsewhere'
  /** A web form: the details the request would record are not the ones its page showed. */
  | 'details_changed'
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
 * What the request disclosed is the list sealed with it, which does not
 * follow later changes to the profile:
 *
 * - A letter keeps, of the list sealed with it when it was written, the
 *   details whose value is still in the text being sent (`stillDisclosed`):
 *   a detail the person took out of the letter by hand is not on the
 *   record. The profile is not read here. If the profile was edited in
 *   between, the page has said so and offered to write the letter again
 *   (`rewriteLetter`); sent as it is, the record still matches the letter.
 *   A letter drafted before lists were sealed with letters has none, and
 *   gets none here: the app does not guess what it carried.
 * - A web form's list is taken now, from the profile as it is: this is
 *   when the person copies the values across.
 *
 * A draft whose broker is no longer a checked entry of the registry, or
 * whose entry no longer gives the draft's channel, is refused: its address
 * is no longer one that was read from the company's own site. An address
 * that has only changed is not refused here; the page shows both.
 *
 * `input.version` is the draft as the page read it. When the draft has
 * changed since, nothing is recorded: the page may be showing an older
 * letter than the one stored.
 *
 * `input.detailsShown`, for a web form, is the stamp of the details its
 * guided page showed (`detailsStamp`). When the request would now record
 * another list (the profile was edited after the page was shown), nothing
 * is recorded. A server action always gives it; `undefined` only from a
 * caller on the server that holds no page's copy.
 */
export async function markSent(
  vault: ProfileVault,
  id: string,
  input: { sentDate: string; subject?: string; body?: string; version?: string; detailsShown?: string },
  clock: Clock
): Promise<MarkSentResult> {
  if (!isIsoDate(input.sentDate)) return { ok: false, reason: 'invalid_date' }
  if (input.sentDate > addDays(clock.serverToday, 1)) return { ok: false, reason: 'future_date' }
  if (input.sentDate < oneYearBefore(clock.today)) return { ok: false, reason: 'too_old' }

  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  if (request.status !== 'draft') return { ok: false, reason: 'not_draft' }
  if (!sameVersion(request, input.version)) return { ok: false, reason: 'changed_elsewhere' }

  const recipient = checkRecipient(request, getBroker(request.brokerSlug))
  if (recipient.state === 'unavailable') {
    return { ok: false, reason: recipient.reason === 'channel_gone' ? 'channel_gone' : 'broker_unverified' }
  }

  const hasLetter = request.channel !== 'web_form'
  if (hasLetter && input.body !== undefined && !hasVisibleText(input.body)) {
    return { ok: false, reason: 'empty_body' }
  }

  const subject = hasLetter ? (input.subject ?? request.letter.subject) : request.letter.subject
  const body = hasLetter ? (input.body ?? request.letter.body) : request.letter.body
  // A letter: what is left, in the text being sent, of the list it was
  // written with. A web form: the values the person copied from its page,
  // which are the profile's as it is now only while the page still showed
  // those. An edit to the profile since then is not in what they copied.
  const disclosed = hasLetter
    ? request.letter.disclosed && stillDisclosed(`${subject}\n${body}`, request.letter.disclosed)
    : (await webFormDisclosure(vault, request)).list
  if (!hasLetter && disclosed && input.detailsShown !== undefined && detailsStamp(disclosed) !== input.detailsShown) {
    return { ok: false, reason: 'details_changed' }
  }

  const done = await markRequestSent(vault, request, {
    sentAt: input.sentDate,
    dueAt: dueDate(input.sentDate, request.letter.responseDays),
    subject,
    body,
    disclosed,
  })
  // The row was a draft when it was read: it has changed in the meantime.
  return done ? { ok: true } : { ok: false, reason: 'changed_elsewhere' }
}

export type RewriteLetterFailure =
  | 'not_found'
  | 'not_draft'
  /** A web-form request: there is no letter to write. */
  | 'no_letter'
  /** The details are the ones the letter already carries. */
  | 'unchanged'
  /** The profile, or its contact mailbox, is gone. */
  | 'no_profile'
  /** The app no longer carries the template version that wrote this letter. */
  | 'no_template'
  /** A correction drafted before its text was kept apart from the letter. */
  | 'no_correction'

/**
 * "Write the letter again with my current details": for a draft letter
 * whose details the profile no longer gives. The letter and the list
 * sealed with it are made again from the template that wrote it, with the
 * values the profile has now, dated `today` (the person's own date).
 *
 * - The wording the person changed is lost: the letter is the template's
 *   again. The page says so before this is called.
 * - A chosen detail that has been taken off the profile is left out of the
 *   letter, the list and the recorded IDs.
 * - The reference code, the recipient and the response time stay as they
 *   are. Whether the recipient is still the registry's is another matter
 *   (`recipient.ts`).
 */
export async function rewriteLetter(
  vault: ProfileVault,
  id: string,
  clock: Pick<Clock, 'today'>
): Promise<{ ok: true } | { ok: false; reason: RewriteLetterFailure }> {
  const request = await getRequest(vault, id)
  if (!request) return { ok: false, reason: 'not_found' }
  if (request.status !== 'draft') return { ok: false, reason: 'not_draft' }
  if (request.channel === 'web_form') return { ok: false, reason: 'no_letter' }

  const template = getTemplateVersion(request.templateId, request.templateVersion)
  if (!template) return { ok: false, reason: 'no_template' }
  const correction = request.kind === 'correction' ? request.letter.correction : undefined
  if (request.kind === 'correction' && !correction) return { ok: false, reason: 'no_correction' }

  if ((await checkLetterDetails(vault, request)).state === 'current' && request.letter.disclosed) {
    return { ok: false, reason: 'unchanged' }
  }
  const now = await currentLetterDisclosure(vault, request)
  if (!now) return { ok: false, reason: 'no_profile' }

  const { recipient } = request.letter
  const { subject, body } = template.render({
    ref: request.refToken,
    date: clock.today,
    recipientName: recipient.name,
    postalAddress: recipient.postalAddress,
    fullName: now.fullName,
    contactEmail: now.contactEmail,
    identifiers: now.identifiers,
    responseDays: request.letter.responseDays,
    correction,
  })

  const done = await changeRequest(vault, request, {
    letter: {
      ...request.letter,
      subject,
      body,
      templateBody: body,
      identifierIds: now.identifierIds,
      disclosed: now.identifiers,
    },
  })
  return done ? { ok: true } : { ok: false, reason: 'not_draft' }
}
