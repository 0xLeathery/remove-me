/**
 * Australian Privacy Principle 12 letter: access to the personal information
 * an organisation holds.
 *
 * The wording was checked on 2026-12-01 against the OAIC's published text
 * of APP 12 (12.1 access, 12.4 time and manner, 12.8 charges). It has not
 * been reviewed by a lawyer.
 *
 * Any change to the wording needs a new `version`, because sent requests
 * record the version they used.
 */
import { complaintParagraph, letterBody } from './layout'
import type { Letter, LetterInput, LetterTemplate } from './types'

function render(input: LetterInput): Letter {
  const subject = `Request for access to my personal information under Australian Privacy Principle 12 (ref ${input.ref})`

  const body = letterBody(input, [
    'Under Australian Privacy Principle 12.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request access to all of the personal information you hold about me, including any marketing segments, scores or inferences linked to me.',
    '',
    `Please give me access by sending a copy to ${input.contactEmail}. This is the manner of access I am requesting under Australian Privacy Principle 12.4.`,
    '',
    'Australian Privacy Principle 12.4 requires you to respond within a reasonable period. Under Australian Privacy Principle 12.8, any charge for giving access must not be excessive and must not apply to the making of this request. If you intend to charge, please tell me the amount before you go ahead. If you refuse access to any of the information, please give me your reasons in writing.',
    '',
    complaintParagraph(input),
  ])

  return { subject, body }
}

export const auApp12: LetterTemplate = {
  id: 'au-app12',
  version: 1,
  wordingVerified: true,
  kind: 'access',
  legalBasis: 'APP 12',
  render,
}
