/**
 * Shapes of the registry files: `registry/brokers/<slug>.yaml` and
 * `registry/rules/<regime>.yaml`.
 *
 * The schemas are strict on purpose. A broker entry must name where its
 * contact details were read (`source_url`) and when (`last_verified`), and
 * an unknown field is an error, so a guessed detail cannot slip in under a
 * new key.
 */
import { z } from 'zod'
import { isIsoDate } from '@/lib/dates'

const text = z.string().trim().min(1)
const httpsUrl = z.url({ protocol: /^https$/ })
const isoDate = z.string().refine(isIsoDate, 'Use a date in the form YYYY-MM-DD')

/** What a request can ask for. There is no "deletion" kind in Australian law. */
export const requestKindSchema = z.enum(['stop_marketing', 'source', 'access', 'correction'])
export type RequestKind = z.infer<typeof requestKindSchema>

export const channelSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('web_form'),
    url: httpsUrl,
    form_fields: z.array(text).default([]),
  }),
  z.strictObject({
    type: z.literal('post'),
    /** The postal address, one line per line. */
    address: text,
  }),
  z.strictObject({
    type: z.literal('email'),
    address: z.email(),
  }),
])
export type Channel = z.infer<typeof channelSchema>

export const brokerSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case words joined by hyphens'),
  name: text,
  legal_name: text.optional(),
  domains: z.array(text).min(1),
  category: z.enum(['people_search', 'marketing', 'financial', 'recruitment', 'risk_mitigation']),
  jurisdictions: z.array(text).min(1),
  channels: z.array(channelSchema).min(1),
  honours: z.array(requestKindSchema).min(1),
  limits: z.array(text).default([]),
  notes: text.optional(),
  verification: z.strictObject({
    status: z.enum(['verified', 'unverified']),
    last_verified: isoDate,
    source_url: httpsUrl,
    method: text,
  }),
})
export type BrokerEntry = z.infer<typeof brokerSchema>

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
