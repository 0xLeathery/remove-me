import { describe, expect, it } from 'vitest'
import { auApp12 } from '../au-app12'
import { auApp7 } from '../au-app7'
import { getTemplate, getTemplateVersion } from '../index'

const input = {
  ref: 'RM-7F3K2Q',
  date: '2026-12-01',
  recipientName: 'Equifax Australia Marketing Services Pty Limited',
  fullName: 'Zebediah Quartermaine',
  contactEmail: 'zeb.quartermaine@example.test',
  responseDays: 30,
}

const POSTAL_ADDRESS = 'GPO Box 13294\nBRISBANE QLD 4001'

/**
 * The middle of the letter exactly as the M2 brief gives it (checked on
 * 2026-12-01 against the OAIC's published text of APP 12). Kept here as its
 * own copy, so the template is compared with the brief and not with itself.
 */
const BRIEF_MIDDLE = [
  'Under Australian Privacy Principle 12.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request access to all of the personal information you hold about me, including any marketing segments, scores or inferences linked to me.',
  '',
  'Please give me access by sending a copy to zeb.quartermaine@example.test. This is the manner of access I am requesting under Australian Privacy Principle 12.4.',
  '',
  'Australian Privacy Principle 12.4 requires you to respond within a reasonable period. Under Australian Privacy Principle 12.8, any charge for giving access must not be excessive and must not apply to the making of this request. If you intend to charge, please tell me the amount before you go ahead. If you refuse access to any of the information, please give me your reasons in writing.',
  '',
  'If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.',
].join('\n')

describe('au-app12', () => {
  it('is version 1 for an access request, with wording checked against the published text', () => {
    expect(auApp12).toMatchObject({
      id: 'au-app12',
      version: 1,
      wordingVerified: true,
      kind: 'access',
      legalBasis: 'APP 12',
    })
    expect(getTemplate('au-app12')).toBe(auApp12)
    expect(getTemplateVersion('au-app12', 1)).toBe(auApp12)
    expect(getTemplateVersion('au-app12', 2)).toBeNull()
  })

  it('writes the subject with the reference', () => {
    expect(auApp12.render(input).subject).toBe(
      'Request for access to my personal information under Australian Privacy Principle 12 (ref RM-7F3K2Q)'
    )
  })

  it('uses the wording of the brief for the middle of the letter, word for word', () => {
    const body = auApp12.render(input).body
    expect(body).toContain(`\n\n${BRIEF_MIDDLE}\n\nPlease quote reference RM-7F3K2Q in your reply.`)
  })

  it('writes the whole letter for the post channel', () => {
    expect(auApp12.render({ ...input, postalAddress: POSTAL_ADDRESS }).body).toMatchInlineSnapshot(`
      "1 December 2026

      Privacy Officer
      Equifax Australia Marketing Services Pty Limited
      GPO Box 13294
      BRISBANE QLD 4001

      Dear Privacy Officer,

      I am writing about personal information you may hold about me. These details should let you find my records:

      Name: Zebediah Quartermaine
      Email: zeb.quartermaine@example.test

      Under Australian Privacy Principle 12.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request access to all of the personal information you hold about me, including any marketing segments, scores or inferences linked to me.

      Please give me access by sending a copy to zeb.quartermaine@example.test. This is the manner of access I am requesting under Australian Privacy Principle 12.4.

      Australian Privacy Principle 12.4 requires you to respond within a reasonable period. Under Australian Privacy Principle 12.8, any charge for giving access must not be excessive and must not apply to the making of this request. If you intend to charge, please tell me the amount before you go ahead. If you refuse access to any of the information, please give me your reasons in writing.

      If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.

      Please quote reference RM-7F3K2Q in your reply.

      Yours faithfully,
      Zebediah Quartermaine"
    `)
  })

  it('has the same header, identifier block, reference line and sign-off as the APP 7 letter', () => {
    const identifiers = [
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Former name', value: 'Zebediah Ashgrove' },
      { label: 'Email', value: 'zeb.quartermaine@example.test' },
    ]
    const access = auApp12.render({ ...input, postalAddress: POSTAL_ADDRESS, identifiers }).body
    const marketing = auApp7.render({ ...input, postalAddress: POSTAL_ADDRESS, identifiers }).body

    const opening = marketing.slice(0, marketing.indexOf('I make the following requests'))
    expect(opening).toContain('Former name: Zebediah Ashgrove\n')
    expect(access.startsWith(opening)).toBe(true)

    const closing = marketing.slice(marketing.indexOf('Please quote reference'))
    expect(closing).toBe('Please quote reference RM-7F3K2Q in your reply.\n\nYours faithfully,\nZebediah Quartermaine')
    expect(access.endsWith(`\n\n${closing}`)).toBe(true)
  })

  it('lists only the identifiers that were chosen, and no address unless one was', () => {
    const body = auApp12.render(input).body
    expect(body).toContain('find my records:\n\nName: Zebediah Quartermaine\nEmail: zeb.quartermaine@example.test\n\nUnder Australian')
    expect(body).not.toMatch(/Address|Phone/)
  })

  it('uses the response time it is given', () => {
    expect(auApp12.render({ ...input, responseDays: 45 }).body).toContain('within 45 days of the date of this letter')
  })

  it('never calls the request a deletion or erasure', () => {
    const { subject, body } = auApp12.render({ ...input, postalAddress: POSTAL_ADDRESS })
    expect(`${subject}\n${body}`).not.toMatch(/delet|eras/i)
  })
})
