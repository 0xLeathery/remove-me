import { describe, expect, it } from 'vitest'
import { auApp12 } from '../au-app12'
import { COMPLAINT_ASKS, auComplaint, type ComplaintInput } from '../au-complaint'
import { getComplaintTemplate, getComplaintTemplateVersion } from '../index'

const input: ComplaintInput = {
  ref: 'RM-7F3K2Q',
  date: '2026-12-01',
  recipientName: 'Equifax Australia Marketing Services Pty Limited',
  fullName: 'Zebediah Quartermaine',
  contactEmail: 'zeb.quartermaine@example.test',
  identifiers: [
    { label: 'Name', value: 'Zebediah Quartermaine' },
    { label: 'Email', value: 'zeb.quartermaine@example.test' },
  ],
  kind: 'stop_marketing',
  sentDate: '2026-10-31',
  basis: { type: 'no_response', daysPassed: 30 },
  responseDays: 30,
}

const POSTAL_ADDRESS = 'GPO Box 13294\nBRISBANE QLD 4001'
const REASON = 'You said you hold nothing about me, but your marketing letters keep arriving.'

/**
 * The middle of the complaint exactly as the M3 brief gives it (A3), with
 * its placeholders filled in by hand. Its own copy, so the template is
 * compared with the brief and not with itself.
 */
function briefMiddle(principle: string, asked: string, paragraph: string): string {
  return [
    'I am writing to make a privacy complaint about how Equifax Australia Marketing Services Pty Limited has handled my personal information.',
    '',
    `On 31 October 2026 I sent you a request under Australian Privacy Principle ${principle} in Schedule 1 to the Privacy Act 1988 (Cth), reference RM-7F3K2Q, asking you to ${asked}.`,
    '',
    paragraph,
    '',
    'To resolve this complaint, I would like you to act on my request and confirm in writing to zeb.quartermaine@example.test that you have done so.',
    '',
    'If I do not receive a response within 30 days of the date of this letter, or the complaint is not resolved, I may make a privacy complaint to the Office of the Australian Information Commissioner.',
  ].join('\n')
}

const NO_RESPONSE =
  'I have not received a response. More than 30 days have passed since then, and I consider that a reasonable period to respond has ended.'

describe('au-complaint', () => {
  it('is version 1, and does not claim its wording was checked against the legislation', () => {
    expect(auComplaint).toMatchObject({ id: 'au-complaint', version: 1, wordingVerified: false })
    expect(getComplaintTemplate('au-complaint')).toBe(auComplaint)
    expect(getComplaintTemplateVersion('au-complaint', 1)).toBe(auComplaint)
    expect(getComplaintTemplateVersion('au-complaint', 2)).toBeNull()
    expect(getComplaintTemplate('au-app7')).toBeNull()
  })

  it('writes the subject with the sent date and the reference', () => {
    expect(auComplaint.render(input)?.subject).toBe(
      'Privacy complaint about my request of 31 October 2026 (ref RM-7F3K2Q)'
    )
  })

  it('uses the wording of the brief when no response came, word for word', () => {
    expect(auComplaint.render(input)?.body).toContain(
      `\n\n${briefMiddle(
        '7.6',
        'stop using or disclosing my personal information for direct marketing and tell me the source of that information',
        NO_RESPONSE
      )}\n\nPlease quote reference RM-7F3K2Q in your reply.`
    )
  })

  it('names the right principle and what was asked for each kind of request', () => {
    expect(COMPLAINT_ASKS).toEqual({
      stop_marketing: {
        principle: '7.6',
        asked:
          'stop using or disclosing my personal information for direct marketing and tell me the source of that information',
      },
      access: { principle: '12.1', asked: 'give me access to the personal information you hold about me' },
      correction: { principle: '13.1', asked: 'correct personal information you hold about me' },
    })
    expect(auComplaint.render({ ...input, kind: 'access' })?.body).toContain(
      briefMiddle('12.1', 'give me access to the personal information you hold about me', NO_RESPONSE)
    )
    expect(auComplaint.render({ ...input, kind: 'correction' })?.body).toContain(
      briefMiddle('13.1', 'correct personal information you hold about me', NO_RESPONSE)
    )
  })

  it('uses the wording of the brief for a refusal, with the date of the response and the person\'s reason', () => {
    const body = auComplaint.render({
      ...input,
      basis: { type: 'unsatisfactory', respondedOn: '2026-11-12', reason: REASON },
    })?.body
    expect(body).toContain(
      briefMiddle(
        '7.6',
        'stop using or disclosing my personal information for direct marketing and tell me the source of that information',
        `You responded on 12 November 2026, but your response does not resolve my request: ${REASON}`
      )
    )
    expect(body).not.toContain('I have not received a response')
  })

  it('writes the whole complaint for the post', () => {
    expect(auComplaint.render({ ...input, postalAddress: POSTAL_ADDRESS })?.body).toMatchInlineSnapshot(`
      "1 December 2026

      Privacy Officer
      Equifax Australia Marketing Services Pty Limited
      GPO Box 13294
      BRISBANE QLD 4001

      Dear Privacy Officer,

      I am writing about personal information you may hold about me. These details should let you find my records:

      Name: Zebediah Quartermaine
      Email: zeb.quartermaine@example.test

      I am writing to make a privacy complaint about how Equifax Australia Marketing Services Pty Limited has handled my personal information.

      On 31 October 2026 I sent you a request under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth), reference RM-7F3K2Q, asking you to stop using or disclosing my personal information for direct marketing and tell me the source of that information.

      I have not received a response. More than 30 days have passed since then, and I consider that a reasonable period to respond has ended.

      To resolve this complaint, I would like you to act on my request and confirm in writing to zeb.quartermaine@example.test that you have done so.

      If I do not receive a response within 30 days of the date of this letter, or the complaint is not resolved, I may make a privacy complaint to the Office of the Australian Information Commissioner.

      Please quote reference RM-7F3K2Q in your reply.

      Yours faithfully,
      Zebediah Quartermaine"
    `)
  })

  it('has the same header, details block, reference line and sign-off as the letters', () => {
    const identifiers = [
      { label: 'Name', value: 'Zebediah Quartermaine' },
      { label: 'Email', value: 'zeb.quartermaine@example.test' },
      { label: 'Address', value: '12 Banksia Street, Paddington QLD 4064, Australia' },
    ]
    const complaint = auComplaint.render({ ...input, postalAddress: POSTAL_ADDRESS, identifiers })!.body
    const letter = auApp12.render({ ...input, postalAddress: POSTAL_ADDRESS, identifiers }).body

    const opening = letter.slice(0, letter.indexOf('Under Australian Privacy Principle 12.1'))
    expect(opening).toContain('Address: 12 Banksia Street, Paddington QLD 4064, Australia\n')
    expect(complaint.startsWith(opening)).toBe(true)

    const closing = letter.slice(letter.indexOf('Please quote reference'))
    expect(complaint.endsWith(`\n\n${closing}`)).toBe(true)
  })

  it('lists exactly the details it is given, and nothing else about the person', () => {
    const body = auComplaint.render(input)!.body
    expect(body).toContain('find my records:\n\nName: Zebediah Quartermaine\nEmail: zeb.quartermaine@example.test\n\nI am writing to make')
    expect(body).not.toMatch(/Address:|Phone:|Former name:/)
  })

  it('uses the response time and the number of days it is given', () => {
    const body = auComplaint.render({ ...input, responseDays: 45, basis: { type: 'no_response', daysPassed: 61 } })!.body
    expect(body).toContain('More than 61 days have passed since then')
    expect(body).toContain('within 45 days of the date of this letter')
  })

  it('writes nothing for a kind of request it has no words for', () => {
    expect(auComplaint.render({ ...input, kind: 'source' })).toBeNull()
    expect(auComplaint.render({ ...input, kind: 'deletion' })).toBeNull()
  })

  it('never calls the request a deletion or erasure', () => {
    for (const kind of ['stop_marketing', 'access', 'correction']) {
      const letter = auComplaint.render({ ...input, kind, postalAddress: POSTAL_ADDRESS })!
      expect(`${letter.subject}\n${letter.body}`).not.toMatch(/delet|eras/i)
    }
  })
})
