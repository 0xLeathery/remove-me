/**
 * Australian Privacy Principle 7 letter: stop direct marketing, stop use and
 * disclosure for other organisations' marketing, and name the source.
 *
 * The wording is fixed by the M1 brief and is a draft: it has not been
 * checked against the legislation (`wordingVerified: false`), and the app
 * says so wherever the letter is shown. Australian law gives no general
 * right to erasure, and this letter does not ask for one.
 *
 * Any change to the wording needs a new `version`.
 */
import { formatLongDate } from '@/lib/dates'
import type { Letter, LetterInput, LetterTemplate } from './types'

function addressLines(input: LetterInput): string[] {
  if (!input.postalAddress) return []
  const lines = input.postalAddress
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  // Some published addresses start with the company name, which the line
  // above the address already gives.
  if (lines[0]?.toLowerCase() === input.recipientName.trim().toLowerCase()) lines.shift()
  return lines
}

function render(input: LetterInput): Letter {
  const identifiers = input.identifiers ?? [
    { label: 'Name', value: input.fullName },
    { label: 'Email', value: input.contactEmail },
  ]

  const subject = `Request under Australian Privacy Principle 7 (ref ${input.ref})`

  const body = [
    formatLongDate(input.date),
    '',
    'Privacy Officer',
    input.recipientName,
    ...addressLines(input),
    '',
    'Dear Privacy Officer,',
    '',
    'I am writing about personal information you may hold about me. These details should let you find my records:',
    '',
    ...identifiers.map((identifier) => `${identifier.label}: ${identifier.value}`),
    '',
    'I make the following requests under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth):',
    '',
    '1. Do not send me direct marketing communications.',
    '2. Do not use or disclose my personal information for the purpose of facilitating direct marketing by other organisations. Please remove me from any marketing list, data set or audience that you sell, rent, license or otherwise supply.',
    '3. Tell me the source of the personal information you hold about me.',
    '',
    `Australian Privacy Principle 7.7 requires you to give effect to these requests within a reasonable period and without charge. Please confirm in writing to ${input.contactEmail} once this has been done, and tell me the source of my information.`,
    '',
    `If I have not heard from you within ${input.responseDays} days of the date of this letter, I intend to complain to the Office of the Australian Information Commissioner.`,
    '',
    `Please quote reference ${input.ref} in your reply.`,
    '',
    'Yours faithfully,',
    input.fullName,
  ].join('\n')

  return { subject, body }
}

export const auApp7: LetterTemplate = {
  id: 'au-app7',
  version: 1,
  wordingVerified: false,
  kind: 'stop_marketing',
  legalBasis: 'APP 7',
  render,
}
