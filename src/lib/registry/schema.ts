/**
 * Shapes of the registry files: `registry/brokers/<slug>.yaml` and
 * `registry/rules/<regime>.yaml`.
 *
 * The schemas are strict on purpose. A verified broker entry must name where
 * its contact details were read (`source_url`), when (`last_verified`) and
 * how (`method`); an entry nobody has checked must say so (`unverified`,
 * with its `origin`) and is then never offered for a request. An unknown
 * field is an error, so a guessed detail cannot slip in under a new key.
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
  'last_name',
  'full_name',
  'email',
  'phone',
  'address',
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
  }),
  z.strictObject({
    type: z.literal('post'),
    /** The postal address, one line per line, in any country. */
    address: text,
  }),
  z.strictObject({
    type: z.literal('email'),
    address: z.email(),
  }),
])
export type Channel = z.infer<typeof channelSchema>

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

export const brokerSchema = z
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
    channels: z.array(channelSchema).min(1),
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
  .refine((entry) => entry.verification.status !== 'verified' || entry.honours.length > 0, {
    path: ['honours'],
    message: 'A verified entry must list at least one kind of request the broker honours',
  })
export type BrokerEntry = z.infer<typeof brokerSchema>
export type VerifiedBrokerEntry = BrokerEntry & { verification: Extract<Verification, { status: 'verified' }> }

/** Whether the entry's contact details were checked against the company's own site. */
export function isVerified(entry: BrokerEntry): entry is VerifiedBrokerEntry {
  return entry.verification.status === 'verified'
}

/**
 * The channels a request may be prepared for. An unverified entry offers
 * none: its email address, postal address and form link were never checked,
 * so nothing may be addressed to them.
 */
export function offeredChannels(entry: BrokerEntry): Channel[] {
  return isVerified(entry) ? entry.channels : []
}

export const rulePackSchema = z.strictObject({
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
})
export type RulePack = z.infer<typeof rulePackSchema>
