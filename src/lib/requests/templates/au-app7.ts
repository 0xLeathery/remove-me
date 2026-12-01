/**
 * Australian Privacy Principle 7 letter: stop direct marketing, stop use and
 * disclosure for other organisations' marketing, and name the source.
 *
 * The wording was checked on 2026-12-01 against the OAIC's published text
 * of APP 7.6 and 7.7 and its guidance that an individual complains to the
 * organisation first and to the OAIC after 30 days without a resolution.
 * It has not been reviewed by a lawyer. Australian law gives no general
 * right to erasure, and this letter does not ask for one.
 *
 * Version 1 was revised once before anything was released. From the first
 * release on, any change to the wording needs a new `version`, because sent
 * requests record the version they used.
 */
import { complaintParagraph, letterBody } from './layout'
import type { Letter, LetterInput, LetterTemplate } from './types'

function render(input: LetterInput): Letter {
  const subject = `Request under Australian Privacy Principle 7 (ref ${input.ref})`

  const body = letterBody(input, [
    'I make the following requests under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth):',
    '',
    '1. Do not send me direct marketing communications.',
    '2. Do not use or disclose my personal information for the purpose of facilitating direct marketing by other organisations. Please remove me from any marketing list, data set or audience that you sell, rent, license or otherwise supply.',
    '3. Tell me the source of the personal information you hold about me.',
    '',
    `Australian Privacy Principle 7.7 requires you to give effect to requests 1 and 2 within a reasonable period, to tell me your source within a reasonable period unless that is impracticable or unreasonable, and not to charge me for any of this. Please confirm in writing to ${input.contactEmail} once this has been done.`,
    '',
    complaintParagraph(input),
  ])

  return { subject, body }
}

export const auApp7: LetterTemplate = {
  id: 'au-app7',
  version: 1,
  wordingVerified: true,
  kind: 'stop_marketing',
  legalBasis: 'APP 7',
  render,
}
