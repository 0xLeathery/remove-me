/**
 * A written privacy complaint to the organisation about a request it did
 * not answer in time, or answered without resolving it. The step the
 * regulator asks for before a complaint to the regulator itself.
 *
 * The wording is the M3 brief's, word for word. The project's owner read
 * the OAIC's page on complaining to an organisation on 2026-12-01 and
 * wrote this wording from the privacy complaint template that page
 * carries. It is based on that template; it is not a copy of it. The page
 * also gives the rule the letter states: complain to the organisation
 * first, in writing, and give it at least 30 days.
 *
 * A complaint is not a request under a provision of the legislation, so
 * there is no legislative wording to check it against: `wordingVerified`
 * stays false and is not what the page reports. Above the complaint the
 * app says which published template the wording is based on and when that
 * was read, from the rule pack (`complaintWordingSource` in
 * `../wording.ts`), and that it is not legal advice. It has not been
 * reviewed by a lawyer.
 *
 * Any change to the wording needs a new `version`, because a complaint
 * records the version that wrote it.
 */
import { formatLongDate } from '@/lib/dates'
import { letterBody } from './layout'
import type { Letter, LetterIdentifier } from './types'

/** Why the complaint is made. */
export type ComplaintBasis =
  | {
      type: 'no_response'
      /**
       * A whole number of days that have passed since the request was
       * sent and been exceeded: the letter says "More than N days".
       */
      daysPassed: number
    }
  | {
      type: 'unsatisfactory'
      /** The day the organisation responded, as `YYYY-MM-DD`. */
      respondedOn: string
      /** Why the response does not resolve the request, in the person's words. */
      reason: string
    }

export interface ComplaintInput {
  /** The request's reference code. */
  ref: string
  /** Date of the complaint as `YYYY-MM-DD`. */
  date: string
  /** The organisation: its legal name, or its name when no legal name is known. */
  recipientName: string
  /** Only for the post. One line per line. */
  postalAddress?: string
  fullName: string
  /** Where the organisation should reply. */
  contactEmail: string
  /** The details the request disclosed. The complaint gives the same, and no more. */
  identifiers: LetterIdentifier[]
  /** The kind of the request complained about. */
  kind: string
  /** The day the request was sent, as `YYYY-MM-DD`. */
  sentDate: string
  basis: ComplaintBasis
  /** How many days the organisation is given to answer the complaint. */
  responseDays: number
}

export interface ComplaintTemplate {
  id: string
  version: number
  /** False until the wording has been checked against the legislation. */
  wordingVerified: boolean
  /** The complaint, or `null` for a kind of request the template has no words for. */
  render(input: ComplaintInput): Letter | null
}

/** For each kind of request: the principle it was made under, and what it asked the organisation to do. */
export const COMPLAINT_ASKS: Record<string, { principle: string; asked: string }> = {
  stop_marketing: {
    principle: '7.6',
    asked:
      'stop using or disclosing my personal information for direct marketing and tell me the source of that information',
  },
  access: { principle: '12.1', asked: 'give me access to the personal information you hold about me' },
  correction: { principle: '13.1', asked: 'correct personal information you hold about me' },
}

function render(input: ComplaintInput): Letter | null {
  if (!Object.hasOwn(COMPLAINT_ASKS, input.kind)) return null
  const { principle, asked } = COMPLAINT_ASKS[input.kind]
  const sent = formatLongDate(input.sentDate)

  const subject = `Privacy complaint about my request of ${sent} (ref ${input.ref})`

  const happened =
    input.basis.type === 'no_response'
      ? `I have not received a response. More than ${input.basis.daysPassed} days have passed since then, and I consider that a reasonable period to respond has ended.`
      : `You responded on ${formatLongDate(input.basis.respondedOn)}, but your response does not resolve my request: ${input.basis.reason}`

  const body = letterBody(input, [
    `I am writing to make a privacy complaint about how ${input.recipientName} has handled my personal information.`,
    '',
    `On ${sent} I sent you a request under Australian Privacy Principle ${principle} in Schedule 1 to the Privacy Act 1988 (Cth), reference ${input.ref}, asking you to ${asked}.`,
    '',
    happened,
    '',
    `To resolve this complaint, I would like you to act on my request and confirm in writing to ${input.contactEmail} that you have done so.`,
    '',
    `If I do not receive a response within ${input.responseDays} days of the date of this letter, or the complaint is not resolved, I may make a privacy complaint to the Office of the Australian Information Commissioner.`,
  ])

  return { subject, body }
}

export const auComplaint: ComplaintTemplate = {
  id: 'au-complaint',
  version: 1,
  wordingVerified: false,
  render,
}
