/**
 * Australian Privacy Principle 13 letter: correction of personal information
 * that is inaccurate, out of date, incomplete, irrelevant or misleading.
 *
 * The wording was checked on 2026-12-01 against the OAIC's published text
 * of APP 13 (13.1 correction, 13.2 notifying others, 13.3 refusal, 13.5
 * time and charges). It has not been reviewed by a lawyer. What is wrong,
 * and what it should say, is the person's own text.
 *
 * Any change to the wording needs a new `version`, because sent requests
 * record the version they used.
 */
import { complaintParagraph, letterBody } from './layout'
import type { Letter, LetterInput, LetterTemplate } from './types'

function render(input: LetterInput): Letter {
  const correction = (input.correction ?? '').replace(/\r\n?/g, '\n').trim()
  if (correction.length === 0) throw new Error('A correction letter needs the correction text')

  const subject = `Request to correct my personal information under Australian Privacy Principle 13 (ref ${input.ref})`

  const body = letterBody(input, [
    'Under Australian Privacy Principle 13.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request that you correct the following personal information you hold about me, which is inaccurate, out of date, incomplete, irrelevant or misleading:',
    '',
    correction,
    '',
    'Under Australian Privacy Principle 13.2, I also request that you notify any other organisation to which you have disclosed this information of the correction.',
    '',
    'Australian Privacy Principle 13.5 requires you to respond within a reasonable period and not to charge me for making this request or for correcting the information. If you refuse, Australian Privacy Principle 13.3 requires you to give me written notice of your reasons and of how I can complain.',
    '',
    complaintParagraph(input),
  ])

  return { subject, body }
}

export const auApp13: LetterTemplate = {
  id: 'au-app13',
  version: 1,
  wordingVerified: true,
  kind: 'correction',
  legalBasis: 'APP 13',
  render,
}
