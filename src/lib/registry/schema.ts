/**
 * Shapes of the registry files: `registry/brokers/<slug>.yaml` and
 * `registry/rules/<regime>.yaml`.
 *
 * The schemas are strict on purpose. A verified broker entry must name where
 * its contact details were read (`source_url`), when (`last_verified`) and
 * how (`method`). An entry nobody has checked must say so (`unverified`,
 * with its `origin`) and is then a name to check and nothing more: it may
 * not carry a channel, or any other detail or claim about the company
 * (`UNCHECKED_DETAILS`). An unknown field is an error, so a guessed detail
 * cannot slip in under a new key.
 */
import { z } from 'zod'
import { isIsoDate } from '@/lib/dates'

const text = z.string().trim().min(1)
const httpsUrl = z.url({ protocol: /^https$/ })
const isoDate = z.string().refine(isIsoDate, 'Use a date in the form YYYY-MM-DD')

/** What a request can ask for. There is no "deletion" kind in Australian law. */
export const requestKindSchema = z.enum(['stop_marketing', 'source', 'access', 'correction'])
export type RequestKind = z.infer<typeof requestKindSchema>

/** Which of the person's details goes into a field of a broker's web form. */
export const formFieldValueSchema = z.enum([
  'first_name',
  /** Given only where the form requires it: a middle name is in no letter and no other request. */
  'middle_name',
  'last_name',
  'full_name',
  'email',
  'phone',
  /** A chosen address on one line. */
  'address',
  /** The same address in the pieces some forms ask for one by one. */
  'address_line1',
  'address_line2',
  'locality',
  'region',
  'postcode',
  /** The name of the country the person lives in (the profile's, not an address's). */
  'country',
  /** Nothing from the profile fits (a comments box, for example). */
  'none',
])
export type FormFieldValue = z.infer<typeof formFieldValueSchema>

export const formFieldSchema = z.strictObject({
  /** The field's label as the form shows it. */
  label: text,
  value: formFieldValueSchema,
  /** Whether the form refuses to be submitted without it. */
  required: z.boolean().default(false),
})
export type FormField = z.infer<typeof formFieldSchema>

/** A detail a broker says it needs in order to find someone's records. */
export const identifierNeedSchema = z.enum(['name', 'email', 'phone', 'address', 'date_of_birth'])
export type IdentifierNeed = z.infer<typeof identifierNeedSchema>

/**
 * The kinds of request one channel takes: a subset of the entry's
 * `honours`. Absent means every kind the entry honours. Some companies
 * take each kind another way (one form to opt out, another to ask for
 * access, an email address for corrections); an entry says so here, so
 * that the app offers a channel only for the kinds it takes.
 */
const channelKinds = z
  .array(requestKindSchema)
  .min(1)
  .refine((kinds) => new Set(kinds).size === kinds.length, 'List each kind once')
  .optional()

/**
 * A domain written on its own (`example.com`, `optout.example.com.au`):
 * labels joined by full stops, ending in a top-level label of two or more
 * letters. The part of an email address after its `@` is one too. A
 * sentence's full stop with a space after it, an abbreviation such as
 * `e.g.` or `U.S.` and a number such as `2.5` are not.
 */
const BARE_DOMAIN = /(?<![\p{L}\p{N}-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,}(?![\p{L}\p{N}-])/u
/** Two letters after a full stop with no space are a domain only when the label before is not a single letter (`e.g`, `i.e`). */
function holdsBareDomain(value: string): boolean {
  for (const match of value.matchAll(new RegExp(BARE_DOMAIN, 'gu'))) {
    const labels = match[0].split('.')
    if (labels.slice(0, -1).every((label) => label.length === 1)) continue
    return true
  }
  return false
}

/** An email address: something, `@`, and a domain. */
const EMAIL_ADDRESS = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u
/** A web address: with its scheme, starting `www.`, or a domain followed by a path. */
const WEB_ADDRESS = /https?:\/\/|\bwww\.|(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}\//iu
/**
 * Six or more digits in one run, with at most two spaces, brackets, full
 * stops or hyphens between any two of them, and a `+` allowed before:
 * `1-800-555-0100`, `(02) 9999 0000`, `13 23 45`. A date written
 * `2026-01-15` is not counted, nor is a year or a short number.
 */
const PHONE_LIKE = /(?<![\p{L}\p{N}])\+?\(?\d(?:[\s().-]{0,2}\d){5,}(?![\p{L}\p{N}])/gu
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function holdsPhoneLike(value: string): boolean {
  return [...value.matchAll(PHONE_LIKE)].some((match) => !ISO_DATE.test(match[0]))
}

/**
 * Which kind of contact detail a text holds, if any: an email address, a
 * web address or a phone-like number. Used on the two fields an unverified
 * entry may have that are free text (`name`, `verification.origin`).
 */
function contactDetailIn(value: string): string | null {
  if (EMAIL_ADDRESS.test(value)) return 'an email address'
  if (WEB_ADDRESS.test(value)) return 'a web address'
  if (holdsPhoneLike(value)) return 'a phone-like number'
  return null
}

/**
 * One sentence about a web form that the guided page shows beside its
 * link (for example that the form asks which right is being exercised).
 * Plain text: one line, no link, no markup, and no domain or email
 * address written out (the form's own link is the entry's `url`).
 */
const formNote = text
  .max(300, 'Keep the note to one sentence (300 characters at most)')
  .refine((note) => !/[\r\n]/.test(note), 'The note is one line')
  .refine(
    (note) => !/https?:\/\/|www\.|[<>]|\]\(/i.test(note) && !holdsBareDomain(note),
    'The note is plain text: no link (not even a bare domain such as example.com), no email address and no markup'
  )

export const channelSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('web_form'),
    url: httpsUrl,
    /**
     * The form's fields in the order the form shows them. Absent when the
     * fields have not been read yet: the link is then still usable, and the
     * guided page says the fields are not recorded.
     */
    form_fields: z.array(formFieldSchema).min(1).optional(),
    form_note: formNote.optional(),
    kinds: channelKinds,
  }),
  z.strictObject({
    type: z.literal('post'),
    /** The postal address, one line per line, in any country. */
    address: text,
    kinds: channelKinds,
  }),
  z.strictObject({
    type: z.literal('email'),
    address: z.email(),
    kinds: channelKinds,
  }),
])
export type Channel = z.infer<typeof channelSchema>

/** Whether a channel takes a kind of request: it names the kind, or names none (and so takes every honoured kind). */
export function channelTakes(channel: Pick<Channel, 'kinds'>, kind: string): boolean {
  return channel.kinds === undefined || (channel.kinds as readonly string[]).includes(kind)
}

export const verificationSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('verified'),
    /** The day the contact details were read from the company's own site. */
    last_verified: isoDate,
    /** The page they were read from. */
    source_url: httpsUrl,
    /** How they were read, in a sentence. */
    method: text,
  }),
  z.strictObject({
    status: z.literal('unverified'),
    /** Where the entry came from, in a sentence. Nobody has checked it. */
    origin: text,
  }),
])
export type Verification = z.infer<typeof verificationSchema>

/**
 * What only a verified entry may hold: the ways to reach the company, and
 * everything the entry says the company does, needs or is called in law.
 * Each is something read from the company's own site. On an entry nobody
 * has checked, any of them would be an unchecked contact detail or claim
 * sitting in the repository, so its presence is an error, even when empty.
 *
 * Kept by hand, and held to the schema by a test: every field of a broker
 * file is listed here or in `UNVERIFIED_FIELDS`.
 */
export const UNCHECKED_DETAILS = [
  'channels',
  'honours',
  'identifiers_needed',
  'expected_days',
  'limits',
  'notes',
  'legal_name',
] as const

/**
 * All an entry nobody has checked consists of: a name to check, where the
 * company is, and where the entry came from.
 */
export const UNVERIFIED_FIELDS = ['slug', 'name', 'domains', 'category', 'jurisdictions', 'verification'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const brokerFields = z
  .strictObject({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case words joined by hyphens'),
    name: text,
    legal_name: text.optional(),
    domains: z.array(text).min(1),
    category: z.enum([
      'people_search',
      'marketing',
      'financial',
      'recruitment',
      'risk_mitigation',
      'business_contacts',
      'property',
    ]),
    jurisdictions: z.array(text).min(1),
    /** How the company takes requests. A verified entry lists at least one; an unverified entry has none. */
    channels: z.array(channelSchema).default([]),
    /** The kinds of request the broker acts on. A verified entry lists at least one. */
    honours: z.array(requestKindSchema).default([]),
    /** The details the broker says it needs to find someone. Shown as a hint. */
    identifiers_needed: z.array(identifierNeedSchema).min(1).optional(),
    /** How many days the broker says it takes. */
    expected_days: z.number().int().positive().optional(),
    limits: z.array(text).default([]),
    notes: text.optional(),
    verification: verificationSchema,
  })
  .refine((entry) => entry.verification.status !== 'verified' || entry.channels.length > 0, {
    path: ['channels'],
    message: 'A verified entry must list at least one way to reach the broker',
  })
  .refine((entry) => entry.verification.status !== 'verified' || entry.honours.length > 0, {
    path: ['honours'],
    message: 'A verified entry must list at least one kind of request the broker honours',
  })
  // Which channel takes which kind (`kinds`). An entry with no channel has
  // already been refused above, or is unverified and has none to check.
  .superRefine((entry, context) => {
    if (entry.channels.length === 0) return

    // 1. A channel takes only kinds the entry honours.
    entry.channels.forEach((channel, index) => {
      for (const kind of channel.kinds ?? []) {
        if (entry.honours.includes(kind)) continue
        context.addIssue({
          code: 'custom',
          path: ['channels', index, 'kinds'],
          message: `This channel takes \`${kind}\`, which the entry's \`honours\` does not list`,
        })
      }
    })

    for (const kind of entry.honours) {
      const takers = entry.channels.map((channel, index) => ({ channel, index })).filter(({ channel }) => channelTakes(channel, kind))

      // 2. Every kind the entry honours can go somewhere.
      if (takers.length === 0) {
        context.addIssue({
          code: 'custom',
          path: ['channels'],
          message: `The entry honours \`${kind}\`, and no channel takes it: add it to a channel's \`kinds\`, or take it out of \`honours\``,
        })
      }

      // 3. At most one web form for a kind, so the form offered is never the app's guess.
      const forms = takers.filter(({ channel }) => channel.type === 'web_form')
      for (const { index } of forms.slice(1)) {
        context.addIssue({
          code: 'custom',
          path: ['channels', index],
          message: `More than one web form could take \`${kind}\`: give each web form the \`kinds\` it takes, with no kind on two of them`,
        })
      }
    }
  })

/**
 * Every field a broker file may have. Each is either one of
 * `UNVERIFIED_FIELDS` or one of `UNCHECKED_DETAILS`: a test fails when a
 * field is added here and put in neither list.
 */
export const BROKER_FIELDS: readonly string[] = Object.keys(brokerFields.shape)

/**
 * One broker file. The file as written is looked at first, before any
 * default is filled in, so that an unverified entry cannot carry one of
 * `UNCHECKED_DETAILS` at all.
 */
export const brokerSchema = z
  .unknown()
  .superRefine((raw, context) => {
    if (!isRecord(raw) || !isRecord(raw.verification) || raw.verification.status !== 'unverified') return
    for (const key of UNCHECKED_DETAILS) {
      if (!Object.hasOwn(raw, key)) continue
      context.addIssue({
        code: 'custom',
        path: [key],
        message: `An unverified entry may not carry \`${key}\`: nobody has checked it against the company's own site`,
      })
    }
    // The two free-text fields it has left may not hold a contact detail either.
    for (const [path, value] of [
      [['name'], raw.name],
      [['verification', 'origin'], raw.verification.origin],
    ] as const) {
      if (typeof value !== 'string') continue
      const found = contactDetailIn(value)
      if (!found) continue
      context.addIssue({
        code: 'custom',
        path: [...path],
        message: `An unverified entry's \`${path.join('.')}\` may not hold ${found}: nobody has checked it against the company's own site`,
      })
    }
  })
  .pipe(brokerFields)
export type BrokerEntry = z.infer<typeof brokerSchema>
export type VerifiedBrokerEntry = BrokerEntry & { verification: Extract<Verification, { status: 'verified' }> }

/** Whether the entry's contact details were checked against the company's own site. */
export function isVerified(entry: BrokerEntry): entry is VerifiedBrokerEntry {
  return entry.verification.status === 'verified'
}

/**
 * The channels a request may be prepared for. An unverified entry offers
 * none, and its file holds none: no way to reach the company has been read
 * from the company's own site.
 */
export function offeredChannels(entry: BrokerEntry): Channel[] {
  return isVerified(entry) ? entry.channels : []
}

/**
 * Something a person can do once, outside any request, that the regime
 * offers (a national opt-out register, for example). Like a broker's
 * contact details, it says where it was read and when.
 */
export const oneOffActionSchema = z.strictObject({
  /** Names the action in what the app stores about it. Never shown. */
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case words joined by hyphens'),
  title: text,
  /** What it is and what it does, in the words of the page it was read from. */
  summary: text,
  /** Where the person does it. The app only links there. */
  link: httpsUrl,
  /** The page the summary was read from, and the day. */
  source_url: httpsUrl,
  read_on: isoDate,
})
export type OneOffAction = z.infer<typeof oneOffActionSchema>

/**
 * How a complaint reaches the regulator. The app prepares text for the
 * person to put into the regulator's own form; it lodges nothing.
 */
export const regulatorComplaintSchema = z
  .strictObject({
    /** What the regulator is called for short, for example in a button. */
    short_name: text,
    /** The template that lays out what the regulator's form asks for. */
    template: text,
    /** The regulator's own online complaint form. */
    form_url: httpsUrl,
    /** The regulator's pages that say what a complaint needs and when one can be made, and the day they were read. */
    source_urls: z.array(httpsUrl).min(1),
    /**
     * The one of those pages the app links to where it says that another
     * dispute scheme may have to be tried first. Named here, so that the
     * link does not depend on the order `source_urls` are listed in.
     */
    schemes_url: httpsUrl,
    read_on: isoDate,
  })
  .refine((value) => value.source_urls.includes(value.schemes_url), {
    path: ['schemes_url'],
    message: 'schemes_url must be one of source_urls: the app links only to a page that was read',
  })
export type RegulatorComplaint = z.infer<typeof regulatorComplaintSchema>

const COMPLAINT_FIELDS = [
  'complaint_template',
  'complaint_response_days',
  'complaint_source_url',
  'complaint_read_on',
] as const

export const rulePackSchema = z
  .strictObject({
    regime: text,
    request_kinds: z.array(requestKindSchema).min(1),
    response_days: z.number().int().positive(),
    regulator: text,
    /** Letter template ID for each request kind that has one. */
    templates: z.partialRecord(requestKindSchema, text),
    /** False until the wording has been checked against the legislation. */
    wording_verified: z.boolean(),
    /** When the wording was checked, and the published text it was checked against. */
    wording_checked_on: isoDate.optional(),
    wording_source: httpsUrl.optional(),
    notice: text,
    /**
     * A written complaint to the organisation, the step before the
     * regulator: its template, how many days the organisation is given to
     * answer it, the regulator's page that gives that time and that the
     * complaint's wording follows, and the day that page was read. All
     * four or none.
     */
    complaint_template: text.optional(),
    complaint_response_days: z.number().int().positive().optional(),
    complaint_source_url: httpsUrl.optional(),
    complaint_read_on: isoDate.optional(),
    regulator_complaint: regulatorComplaintSchema.optional(),
    /**
     * How many days after a request was recorded as done the app reminds
     * the person to check that broker again. **The app's own choice, not a
     * period from any law**: brokers keep collecting, so details can come
     * back. Absent means no reminder.
     */
    recheck_days: z.number().int().positive().optional(),
    one_off_actions: z
      .array(oneOffActionSchema)
      .default([])
      .refine((actions) => new Set(actions.map((action) => action.id)).size === actions.length, {
        message: 'Each one-off action needs its own id',
      }),
  })
  .superRefine((pack, context) => {
    const given = COMPLAINT_FIELDS.filter((field) => pack[field] !== undefined)
    if (given.length === 0 || given.length === COMPLAINT_FIELDS.length) return
    for (const field of COMPLAINT_FIELDS) {
      if (pack[field] !== undefined) continue
      context.addIssue({
        code: 'custom',
        path: [field],
        message: `Give ${COMPLAINT_FIELDS.join(', ')} together`,
      })
    }
  })
export type RulePack = z.infer<typeof rulePackSchema>
