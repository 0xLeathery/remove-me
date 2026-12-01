import { describe, expect, it } from 'vitest'
import { auApp13 } from '../au-app13'
import { auApp7 } from '../au-app7'
import { getTemplate, getTemplateVersion } from '../index'

const CORRECTION =
  'You list my address as 21 Banksia Street. It should say 12 Banksia Street, Paddington QLD 4064.'

const input = {
  ref: 'RM-7F3K2Q',
  date: '2026-12-01',
  recipientName: 'Example Data Pty Ltd',
  fullName: 'Zebediah Quartermaine',
  contactEmail: 'zeb.quartermaine@example.test',
  responseDays: 30,
  correction: CORRECTION,
}

const POSTAL_ADDRESS = 'PO Box 1\nBRISBANE QLD 4000'

/**
 * The middle of the letter exactly as the M2 brief gives it (checked on
 * 2026-12-01 against the OAIC's published text of APP 13), around the text
 * the person enters. Kept here as its own copy.
 */
const BRIEF_MIDDLE = [
  'Under Australian Privacy Principle 13.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request that you correct the following personal information you hold about me, which is inaccurate, out of date, incomplete, irrelevant or misleading:',
  '',
  CORRECTION,
  '',
  'Under Australian Privacy Principle 13.2, I also request that you notify any other organisation to which you have disclosed this information of the correction.',
  '',
  'Australian Privacy Principle 13.5 requires you to respond within a reasonable period and not to charge me for making this request or for correcting the information. If you refuse, Australian Privacy Principle 13.3 requires you to give me written notice of your reasons and of how I can complain.',
  '',
  'If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.',
].join('\n')

describe('au-app13', () => {
  it('is version 1 for a correction request, with wording checked against the published text', () => {
    expect(auApp13).toMatchObject({
      id: 'au-app13',
      version: 1,
      wordingVerified: true,
      kind: 'correction',
      legalBasis: 'APP 13',
    })
    expect(getTemplate('au-app13')).toBe(auApp13)
    expect(getTemplateVersion('au-app13', 1)).toBe(auApp13)
    expect(getTemplateVersion('au-app13', 0)).toBeNull()
  })

  it('writes the subject with the reference', () => {
    expect(auApp13.render(input).subject).toBe(
      'Request to correct my personal information under Australian Privacy Principle 13 (ref RM-7F3K2Q)'
    )
  })

  it('uses the wording of the brief for the middle of the letter, word for word', () => {
    const body = auApp13.render(input).body
    expect(body).toContain(`\n\n${BRIEF_MIDDLE}\n\nPlease quote reference RM-7F3K2Q in your reply.`)
  })

  it('writes the whole letter for the post channel', () => {
    expect(auApp13.render({ ...input, postalAddress: POSTAL_ADDRESS }).body).toMatchInlineSnapshot(`
      "1 December 2026

      Privacy Officer
      Example Data Pty Ltd
      PO Box 1
      BRISBANE QLD 4000

      Dear Privacy Officer,

      I am writing about personal information you may hold about me. These details should let you find my records:

      Name: Zebediah Quartermaine
      Email: zeb.quartermaine@example.test

      Under Australian Privacy Principle 13.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request that you correct the following personal information you hold about me, which is inaccurate, out of date, incomplete, irrelevant or misleading:

      You list my address as 21 Banksia Street. It should say 12 Banksia Street, Paddington QLD 4064.

      Under Australian Privacy Principle 13.2, I also request that you notify any other organisation to which you have disclosed this information of the correction.

      Australian Privacy Principle 13.5 requires you to respond within a reasonable period and not to charge me for making this request or for correcting the information. If you refuse, Australian Privacy Principle 13.3 requires you to give me written notice of your reasons and of how I can complain.

      If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.

      Please quote reference RM-7F3K2Q in your reply.

      Yours faithfully,
      Zebediah Quartermaine"
    `)
  })

  it('has the same header, identifier block, reference line and sign-off as the APP 7 letter', () => {
    const identifiers = [
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: 'zeb.quartermaine@example.test' },
      { label: 'Address', value: '12 Banksia Street, Paddington QLD 4064, Australia' },
    ]
    const correction = auApp13.render({ ...input, postalAddress: POSTAL_ADDRESS, identifiers }).body
    const marketing = auApp7.render({ ...input, postalAddress: POSTAL_ADDRESS, identifiers }).body

    const opening = marketing.slice(0, marketing.indexOf('I make the following requests'))
    expect(opening).toContain('Address: 12 Banksia Street, Paddington QLD 4064, Australia\n')
    expect(correction.startsWith(opening)).toBe(true)

    const closing = marketing.slice(marketing.indexOf('Please quote reference'))
    expect(correction.endsWith(`\n\n${closing}`)).toBe(true)
  })

  it('keeps the lines of the correction text and trims the space around it', () => {
    const body = auApp13.render({ ...input, correction: '\n  Line one.\r\nLine two.\n\n' }).body
    expect(body).toContain('irrelevant or misleading:\n\nLine one.\nLine two.\n\nUnder Australian Privacy Principle 13.2')
  })

  it('refuses to write a correction letter that says nothing about what is wrong', () => {
    expect(() => auApp13.render({ ...input, correction: undefined })).toThrow(/correction/i)
    expect(() => auApp13.render({ ...input, correction: ' \n ' })).toThrow(/correction/i)
  })

  it('uses the response time it is given', () => {
    expect(auApp13.render({ ...input, responseDays: 45 }).body).toContain('within 45 days of the date of this letter')
  })

  it('never calls the request a deletion or erasure', () => {
    const { subject, body } = auApp13.render({ ...input, postalAddress: POSTAL_ADDRESS })
    expect(`${subject}\n${body}`).not.toMatch(/delet|eras/i)
  })
})
