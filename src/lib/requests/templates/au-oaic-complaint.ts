/**
 * What the Office of the Australian Information Commissioner (OAIC) says a
 * privacy complaint to it must include, laid out for one request: a piece
 * of text under each heading, in the OAIC's order, for the person to paste
 * into the OAIC's own form. This is not a letter, and the app lodges
 * nothing.
 *
 * The headings and the notes follow the OAIC's pages "Complain to an
 * organisation or agency" and "Lodge a privacy complaint with us" as they
 * were read on 2026-12-01 (the addresses are in the rule pack). A complaint
 * must include: the person's name; contact details; the organisation's
 * name; a description of the complaint (what happened and when); a copy of
 * the written complaint made to the organisation and its response; any
 * reference numbers; any action the organisation has taken; the outcome
 * wanted; and the organisation's ABN if known.
 *
 * A pure function. Any change to the wording needs a new `version`.
 */
import { formatLongDate } from '@/lib/dates'
import type { LetterIdentifier } from './types'

/** How something reached the organisation: by which channel, and to which address. */
export interface SentHow {
  /** `email`, `post` or `web_form`. */
  channel: string
  /** The email address, the postal address (one line per line) or the form's link. */
  to?: string
}

export interface RegulatorInput {
  fullName: string
  contactEmail: string
  /** Contact details the request disclosed besides the contact email: phone numbers, addresses. */
  otherContact: LetterIdentifier[]
  organisation: {
    /** Its legal name when the registry entry has one, else its name. */
    name: string
    site?: string
  }
  /** The kind of the request. */
  kind: string
  ref: string
  /** The day the request was sent, as `YYYY-MM-DD`, and how. */
  sentDate: string
  sentHow: SentHow
  /**
   * What was recorded after the request was sent, in order: the replies
   * (`acknowledged`, `action_required`, `action_done`, `refused`) and
   * `complaint_sent`. Each with its day and the person's note, if any.
   */
  events: { type: string; date: string; note?: string }[]
  /** The written complaint to the organisation, as it was sent. */
  complaint: { sentDate: string; how: SentHow; subject: string; body: string }
  /** The days the organisation was given to answer the complaint. */
  complaintResponseDays: number
  /** The outcome the person wants, in their own words. Default: by kind. */
  outcome?: string
}

export interface RegulatorSection {
  id: string
  /** What the regulator asks for, said to the person. */
  heading: string
  /** The text to paste under it. */
  text: string
  /** The person may change this text before copying it. */
  editable?: boolean
  /** Not text to paste: something for the person to add themselves. */
  instruction?: boolean
}

export interface RegulatorTemplate {
  id: string
  version: number
  /** The sections in the regulator's order, or `null` for a kind of request the template has no words for. */
  render(input: RegulatorInput): RegulatorSection[] | null
  /** What the page says around the sections. `days` is the time the organisation is given to answer a complaint. */
  notes(days: number): { rule: string; lodgesNothing: string; withdraw: string; schemes: string }
}

/** For each kind of request: the principle, what it asked of the organisation, and the outcome to ask for. */
const ASKS: Record<string, { principle: string; asked: string; outcome: string }> = {
  stop_marketing: {
    principle: '7.6',
    asked:
      'stop using or disclosing my personal information for direct marketing and to tell me the source of that information',
    outcome:
      'stop using or disclosing my personal information for direct marketing, to tell me the source of that information, and to confirm in writing that it has done so',
  },
  access: {
    principle: '12.1',
    asked: 'give me access to the personal information it holds about me',
    outcome: 'give me access to the personal information it holds about me, and to confirm in writing that it has done so',
  },
  correction: {
    principle: '13.1',
    asked: 'correct personal information it holds about me',
    outcome: 'correct the personal information it holds about me, and to confirm in writing that it has done so',
  },
}

function how(sent: SentHow): string {
  const to = (sent.to ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(', ')
  if (sent.channel === 'web_form') return to ? `through its own web form (${to})` : 'through its own web form'
  const by = sent.channel === 'post' ? 'by post' : 'by email'
  return to ? `${by} to ${to}` : by
}

function withNote(sentence: string, note: string | undefined): string {
  return note ? `${sentence} My note: ${note}` : sentence
}

/** One recorded reply as a sentence, or `null` for an event that is not a reply. */
function reply(event: RegulatorInput['events'][number], afterComplaint: boolean): string | null {
  const on = `On ${formatLongDate(event.date)}`
  switch (event.type) {
    case 'acknowledged':
      return withNote(`${on} it acknowledged my ${afterComplaint ? 'complaint' : 'request'}.`, event.note)
    case 'action_required':
      return withNote(`${on} it asked me for something before it would act.`, event.note)
    case 'action_done':
      return withNote(`${on} I gave it what it asked for.`, event.note)
    case 'refused':
      return withNote(
        afterComplaint
          ? `${on} it responded to my complaint, and its response does not resolve it.`
          : `${on} it refused my request.`,
        event.note
      )
    default:
      return null
  }
}

/** Replies that are something the organisation did. */
const FROM_THEM = ['acknowledged', 'action_required', 'refused']

function render(input: RegulatorInput): RegulatorSection[] | null {
  if (!Object.hasOwn(ASKS, input.kind)) return null
  const asks = ASKS[input.kind]
  const organisation = input.organisation.name

  const complaintAt = input.events.map((event) => event.type).lastIndexOf('complaint_sent')
  const before = complaintAt < 0 ? input.events : input.events.slice(0, complaintAt)
  const after = complaintAt < 0 ? [] : input.events.slice(complaintAt + 1)

  const sentences = (events: RegulatorInput['events'], afterComplaint: boolean): string[] =>
    events.map((event) => reply(event, afterComplaint)).filter((line): line is string => line !== null)

  const responses = sentences(after, true)
  const noResponse = `I have not received a response to my complaint in the ${input.complaintResponseDays} days I gave it.`
  const complained = `On ${formatLongDate(input.complaint.sentDate)} I sent it a written privacy complaint about this, ${how(input.complaint.how)}.`

  const happened = [
    `On ${formatLongDate(input.sentDate)} I sent ${organisation} a request under Australian Privacy Principle ${asks.principle} in Schedule 1 to the Privacy Act 1988 (Cth), asking it to ${asks.asked}. I sent it ${how(input.sentHow)}. The reference on my request is ${input.ref}.`,
    ...sentences(before, false),
    complained,
    ...(responses.length > 0 ? responses : [noResponse]),
  ]

  const actions = [
    ...sentences(
      before.filter((event) => FROM_THEM.includes(event.type)),
      false
    ),
    ...sentences(
      after.filter((event) => FROM_THEM.includes(event.type)),
      true
    ),
  ]

  return [
    { id: 'name', heading: 'Your name', text: input.fullName },
    {
      id: 'contact',
      heading: 'Your contact details',
      text: [`Email: ${input.contactEmail}`, ...input.otherContact.map((detail) => `${detail.label}: ${detail.value}`)].join(
        '\n'
      ),
    },
    {
      id: 'organisation',
      heading: 'The organisation you are complaining about',
      text: [organisation, ...(input.organisation.site ? [`Website: ${input.organisation.site}`] : [])].join('\n'),
    },
    { id: 'happened', heading: 'What happened and when', text: happened.join('\n\n') },
    {
      id: 'complaint',
      heading: 'Your complaint to the organisation and its response',
      text: [
        `My complaint to ${organisation}, sent on ${formatLongDate(input.complaint.sentDate)} ${how(input.complaint.how)}:`,
        '',
        `Subject: ${input.complaint.subject}`,
        '',
        input.complaint.body,
        '',
        'Its response:',
        '',
        responses.length > 0 ? responses.join('\n\n') : `None. ${noResponse}`,
      ].join('\n'),
    },
    {
      id: 'references',
      heading: 'Reference numbers',
      text: `The reference on my request and my complaint: ${input.ref}`,
    },
    {
      id: 'action',
      heading: 'Action the organisation has taken',
      text: actions.length > 0 ? actions.join('\n\n') : 'None that I know of.',
    },
    {
      id: 'outcome',
      heading: 'The outcome you want',
      text: input.outcome ?? `I want ${organisation} to ${asks.outcome}.`,
      editable: true,
    },
    {
      id: 'abn',
      heading: 'The organisation’s ABN',
      text: 'Add the organisation’s ABN here if you know it.',
      instruction: true,
    },
  ]
}

export const auOaicComplaint: RegulatorTemplate = {
  id: 'au-oaic-complaint',
  version: 1,
  render,
  notes: (days) => ({
    rule: `You must complain to the organisation first and give it at least ${days} days. If it does not respond within ${days} days, or you are not happy with its response, you can lodge a complaint with the OAIC.`,
    lodgesNothing:
      'This app lodges nothing. It lays out what the OAIC says a complaint must include, for you to paste into the OAIC’s own form and lodge yourself.',
    withdraw: 'You can withdraw your complaint at any time.',
    schemes:
      'For some industries (energy and water, financial services, telecommunications, public transport in Victoria, tolling) an external dispute resolution scheme may have to be tried before the OAIC.',
  }),
}
