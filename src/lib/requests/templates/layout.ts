/**
 * The parts every Australian letter shares: the date and recipient at the
 * top, the details that let the broker find the person's records, the
 * reference line and the sign-off. Each template supplies only its middle.
 *
 * Changing anything here changes every letter, so it needs a new `version`
 * on each template that uses it (sent requests record the version they used).
 */
import { formatLongDate } from '@/lib/dates'
import type { LetterInput } from './types'

/**
 * Who the letter is addressed to, as its first lines after the date: the
 * privacy officer, the organisation and, for the post, its address.
 *
 * Exported so that a draft's address can be replaced in a letter already
 * written (`src/lib/requests/recipient.ts`).
 */
export function recipientBlock(recipientName: string, postalAddress?: string): string[] {
  const lines = (postalAddress ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  // Some published addresses start with the company name, which the line
  // above the address already gives.
  if (lines[0]?.toLowerCase() === recipientName.trim().toLowerCase()) lines.shift()
  return ['Privacy Officer', recipientName, ...lines]
}

/**
 * The whole letter around `middle` (the request itself, one entry per line,
 * `''` for an empty line).
 */
export function letterBody(
  input: Pick<LetterInput, 'ref' | 'date' | 'recipientName' | 'postalAddress' | 'fullName' | 'contactEmail' | 'identifiers'>,
  middle: readonly string[]
): string {
  const identifiers = input.identifiers ?? [
    { label: 'Name', value: input.fullName },
    { label: 'Email', value: input.contactEmail },
  ]

  return [
    formatLongDate(input.date),
    '',
    ...recipientBlock(input.recipientName, input.postalAddress),
    '',
    'Dear Privacy Officer,',
    '',
    'I am writing about personal information you may hold about me. These details should let you find my records:',
    '',
    ...identifiers.map((identifier) => `${identifier.label}: ${identifier.value}`),
    '',
    ...middle,
    '',
    `Please quote reference ${input.ref} in your reply.`,
    '',
    'Yours faithfully,',
    input.fullName,
  ].join('\n')
}

/** The closing paragraph every letter ends its request with. */
export function complaintParagraph(input: LetterInput): string {
  return `If I have not heard from you within ${input.responseDays} days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.`
}
