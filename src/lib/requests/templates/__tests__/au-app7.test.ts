import { describe, expect, it } from 'vitest'
import { auApp7 } from '../au-app7'
import { getTemplate } from '../index'

const input = {
  ref: 'RM-7F3K2Q',
  date: '2026-12-01',
  recipientName: 'Equifax Australia Marketing Services Pty Limited',
  fullName: 'Zebediah Quartermaine',
  contactEmail: 'zeb.quartermaine@example.test',
  responseDays: 30,
}

const POSTAL_ADDRESS = 'GPO Box 13294\nBRISBANE QLD 4001'

describe('au-app7', () => {
  it('is version 1, with wording checked against the published text', () => {
    expect(auApp7.id).toBe('au-app7')
    expect(auApp7.version).toBe(1)
    expect(auApp7.wordingVerified).toBe(true)
    expect(getTemplate('au-app7')).toBe(auApp7)
    expect(getTemplate('nothing')).toBeNull()
  })

  it('writes the subject with the reference', () => {
    expect(auApp7.render(input).subject).toBe(
      'Request under Australian Privacy Principle 7 (ref RM-7F3K2Q)'
    )
  })

  it('writes the letter for the post channel with the postal address', () => {
    expect(auApp7.render({ ...input, postalAddress: POSTAL_ADDRESS }).body).toMatchInlineSnapshot(`
      "1 December 2026

      Privacy Officer
      Equifax Australia Marketing Services Pty Limited
      GPO Box 13294
      BRISBANE QLD 4001

      Dear Privacy Officer,

      I am writing about personal information you may hold about me. These details should let you find my records:

      Name: Zebediah Quartermaine
      Email: zeb.quartermaine@example.test

      I make the following requests under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth):

      1. Do not send me direct marketing communications.
      2. Do not use or disclose my personal information for the purpose of facilitating direct marketing by other organisations. Please remove me from any marketing list, data set or audience that you sell, rent, license or otherwise supply.
      3. Tell me the source of the personal information you hold about me.

      Australian Privacy Principle 7.7 requires you to give effect to requests 1 and 2 within a reasonable period, to tell me your source within a reasonable period unless that is impracticable or unreasonable, and not to charge me for any of this. Please confirm in writing to zeb.quartermaine@example.test once this has been done.

      If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.

      Please quote reference RM-7F3K2Q in your reply.

      Yours faithfully,
      Zebediah Quartermaine"
    `)
  })

  it('leaves the postal address out for any other channel', () => {
    expect(auApp7.render(input).body).toMatchInlineSnapshot(`
      "1 December 2026

      Privacy Officer
      Equifax Australia Marketing Services Pty Limited

      Dear Privacy Officer,

      I am writing about personal information you may hold about me. These details should let you find my records:

      Name: Zebediah Quartermaine
      Email: zeb.quartermaine@example.test

      I make the following requests under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth):

      1. Do not send me direct marketing communications.
      2. Do not use or disclose my personal information for the purpose of facilitating direct marketing by other organisations. Please remove me from any marketing list, data set or audience that you sell, rent, license or otherwise supply.
      3. Tell me the source of the personal information you hold about me.

      Australian Privacy Principle 7.7 requires you to give effect to requests 1 and 2 within a reasonable period, to tell me your source within a reasonable period unless that is impracticable or unreasonable, and not to charge me for any of this. Please confirm in writing to zeb.quartermaine@example.test once this has been done.

      If I have not heard from you within 30 days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.

      Please quote reference RM-7F3K2Q in your reply.

      Yours faithfully,
      Zebediah Quartermaine"
    `)
  })

  it('does not repeat the recipient when the postal address starts with the same line', () => {
    // The registry address for Equifax begins with the legal name.
    const body = auApp7.render({
      ...input,
      postalAddress: `Equifax Australia Marketing Services Pty Limited\n${POSTAL_ADDRESS}\n`,
    }).body
    expect(body).toBe(auApp7.render({ ...input, postalAddress: POSTAL_ADDRESS }).body)
    expect(body.match(/Equifax Australia Marketing Services Pty Limited/g)).toHaveLength(1)
  })

  it('lists only the identifiers that were chosen', () => {
    const body = auApp7.render({
      ...input,
      identifiers: [{ label: 'Name', value: 'Zebediah Quartermaine' }],
    }).body
    expect(body).toContain('find my records:\n\nName: Zebediah Quartermaine\n\nI make the following')
    // The reply address is still given further down.
    expect(body).toContain('Please confirm in writing to zeb.quartermaine@example.test')
  })

  it('uses the response time it is given', () => {
    expect(auApp7.render({ ...input, responseDays: 45 }).body).toContain(
      'within 45 days of the date of this letter'
    )
  })

  it('never calls the request a deletion or erasure', () => {
    const { subject, body } = auApp7.render({ ...input, postalAddress: POSTAL_ADDRESS })
    expect(`${subject}\n${body}`).not.toMatch(/delet|eras/i)
  })
})
