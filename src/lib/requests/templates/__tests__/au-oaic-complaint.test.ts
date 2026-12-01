import { describe, expect, it } from 'vitest'
import { auOaicComplaint, type RegulatorInput } from '../au-oaic-complaint'
import { getRegulatorTemplate } from '../index'

const COMPLAINT_BODY = 'Dear Privacy Officer,\n\nI am writing to make a privacy complaint.\n\nYours faithfully,\nZebediah Quartermaine'

const input: RegulatorInput = {
  fullName: 'Zebediah Quartermaine',
  contactEmail: 'zeb.quartermaine@example.test',
  otherContact: [],
  organisation: { name: 'Equifax Australia Marketing Services Pty Limited', site: 'equifax.com.au' },
  kind: 'stop_marketing',
  ref: 'RM-7F3K2Q',
  sentDate: '2026-09-01',
  sentHow: { channel: 'email', to: 'customercomplaintsAU@equifax.com' },
  events: [{ type: 'complaint_sent', date: '2026-10-05' }],
  complaint: {
    sentDate: '2026-10-05',
    how: { channel: 'email', to: 'customercomplaintsAU@equifax.com' },
    subject: 'Privacy complaint about my request of 1 September 2026 (ref RM-7F3K2Q)',
    body: COMPLAINT_BODY,
  },
  complaintResponseDays: 30,
}

function section(id: string, from: RegulatorInput = input) {
  const found = auOaicComplaint.render(from)?.find((item) => item.id === id)
  if (!found) throw new Error(`No section ${id}`)
  return found
}

describe('au-oaic-complaint', () => {
  it('is version 1 and is the template the rule pack names', () => {
    expect(auOaicComplaint).toMatchObject({ id: 'au-oaic-complaint', version: 1 })
    expect(getRegulatorTemplate('au-oaic-complaint')).toBe(auOaicComplaint)
    expect(getRegulatorTemplate('au-complaint')).toBeNull()
  })

  it('has a heading for each thing the OAIC says a complaint must include, in the OAIC\'s order', () => {
    expect(auOaicComplaint.render(input)?.map((item) => [item.id, item.heading])).toEqual([
      ['name', 'Your name'],
      ['contact', 'Your contact details'],
      ['organisation', 'The organisation you are complaining about'],
      ['happened', 'What happened and when'],
      ['complaint', 'Your complaint to the organisation and its response'],
      ['references', 'Reference numbers'],
      ['action', 'Action the organisation has taken'],
      ['outcome', 'The outcome you want'],
      ['abn', 'The organisation’s ABN'],
    ])
  })

  it('gives the name, and the contact email and nothing else unless the request disclosed it', () => {
    expect(section('name').text).toBe('Zebediah Quartermaine')
    expect(section('contact').text).toBe('Email: zeb.quartermaine@example.test')

    const more = {
      ...input,
      otherContact: [
        { label: 'Phone', value: '+61 491 570 156' },
        { label: 'Address', value: '12 Banksia Street, Paddington QLD 4064, Australia' },
      ],
    }
    expect(section('contact', more).text).toBe(
      'Email: zeb.quartermaine@example.test\nPhone: +61 491 570 156\nAddress: 12 Banksia Street, Paddington QLD 4064, Australia'
    )
  })

  it('names the organisation by its legal name and its site', () => {
    expect(section('organisation').text).toBe(
      'Equifax Australia Marketing Services Pty Limited\nWebsite: equifax.com.au'
    )
    expect(section('organisation', { ...input, organisation: { name: 'Example Data Co' } }).text).toBe('Example Data Co')
  })

  it('tells what happened from the timeline when no response ever came', () => {
    expect(section('happened').text).toBe(
      [
        'On 1 September 2026 I sent Equifax Australia Marketing Services Pty Limited a request under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth), asking it to stop using or disclosing my personal information for direct marketing and to tell me the source of that information. I sent it by email to customercomplaintsAU@equifax.com. The reference on my request is RM-7F3K2Q.',
        'On 5 October 2026 I sent it a written privacy complaint about this, by email to customercomplaintsAU@equifax.com.',
        'I have not received a response to my complaint in the 30 days I gave it.',
      ].join('\n\n')
    )
  })

  it('tells each recorded reply with its date and note, the complaint, and what the response to it was', () => {
    const refused: RegulatorInput = {
      ...input,
      kind: 'access',
      sentHow: { channel: 'post', to: 'GPO Box 13294\nBRISBANE QLD 4001' },
      events: [
        { type: 'acknowledged', date: '2026-09-03', note: 'An automatic reply.' },
        { type: 'action_required', date: '2026-09-10', note: 'They wanted a copy of my licence.' },
        { type: 'action_done', date: '2026-09-11' },
        { type: 'refused', date: '2026-09-20', note: 'They said they hold nothing.' },
        { type: 'complaint_sent', date: '2026-10-05' },
        { type: 'refused', date: '2026-10-19', note: 'They repeated their first answer.' },
      ],
    }
    expect(section('happened', refused).text).toBe(
      [
        'On 1 September 2026 I sent Equifax Australia Marketing Services Pty Limited a request under Australian Privacy Principle 12.1 in Schedule 1 to the Privacy Act 1988 (Cth), asking it to give me access to the personal information it holds about me. I sent it by post to GPO Box 13294, BRISBANE QLD 4001. The reference on my request is RM-7F3K2Q.',
        'On 3 September 2026 it acknowledged my request. My note: An automatic reply.',
        'On 10 September 2026 it asked me for something before it would act. My note: They wanted a copy of my licence.',
        'On 11 September 2026 I gave it what it asked for.',
        'On 20 September 2026 it refused my request. My note: They said they hold nothing.',
        'On 5 October 2026 I sent it a written privacy complaint about this, by email to customercomplaintsAU@equifax.com.',
        'On 19 October 2026 it responded to my complaint, and its response does not resolve it. My note: They repeated their first answer.',
      ].join('\n\n')
    )
  })

  it('says a request went through the organisation\'s own web form', () => {
    const form = { ...input, sentHow: { channel: 'web_form', to: 'https://example.test/privacy/opt-out' } }
    expect(section('happened', form).text).toContain(
      'I sent it through its own web form (https://example.test/privacy/opt-out).'
    )
  })

  it('gives the complaint in full with its date, and the response', () => {
    expect(section('complaint').text).toBe(
      [
        'My complaint to Equifax Australia Marketing Services Pty Limited, sent on 5 October 2026 by email to customercomplaintsAU@equifax.com:',
        '',
        'Subject: Privacy complaint about my request of 1 September 2026 (ref RM-7F3K2Q)',
        '',
        COMPLAINT_BODY,
        '',
        'Its response:',
        '',
        'None. I have not received a response to my complaint in the 30 days I gave it.',
      ].join('\n')
    )

    const answered = {
      ...input,
      events: [
        { type: 'complaint_sent', date: '2026-10-05' },
        { type: 'refused', date: '2026-10-19', note: 'They repeated their first answer.' },
      ],
    }
    expect(section('complaint', answered).text).toMatch(
      /Its response:\n\nOn 19 October 2026 it responded to my complaint, and its response does not resolve it\. My note: They repeated their first answer\.$/
    )
  })

  it('gives the reference code', () => {
    expect(section('references').text).toBe('The reference on my request and my complaint: RM-7F3K2Q')
  })

  it('lists the action the organisation took from the recorded replies, or says there was none', () => {
    expect(section('action').text).toBe('None that I know of.')

    const some = {
      ...input,
      events: [
        { type: 'acknowledged', date: '2026-09-03' },
        { type: 'action_required', date: '2026-09-10', note: 'They wanted a copy of my licence.' },
        { type: 'action_done', date: '2026-09-11' },
        { type: 'complaint_sent', date: '2026-10-05' },
      ],
    }
    expect(section('action', some).text).toBe(
      'On 3 September 2026 it acknowledged my request.\n\nOn 10 September 2026 it asked me for something before it would act. My note: They wanted a copy of my licence.'
    )
  })

  it('offers an outcome by kind, to act on the request and confirm in writing, and takes the person\'s own instead', () => {
    expect(section('outcome')).toMatchObject({
      editable: true,
      text: 'I want Equifax Australia Marketing Services Pty Limited to stop using or disclosing my personal information for direct marketing, to tell me the source of that information, and to confirm in writing that it has done so.',
    })
    expect(section('outcome', { ...input, kind: 'access' }).text).toBe(
      'I want Equifax Australia Marketing Services Pty Limited to give me access to the personal information it holds about me, and to confirm in writing that it has done so.'
    )
    expect(section('outcome', { ...input, kind: 'correction' }).text).toBe(
      'I want Equifax Australia Marketing Services Pty Limited to correct the personal information it holds about me, and to confirm in writing that it has done so.'
    )
    expect(section('outcome', { ...input, outcome: 'An apology.' }).text).toBe('An apology.')
  })

  it('leaves the ABN to the person', () => {
    expect(section('abn')).toMatchObject({ instruction: true, text: 'Add the organisation’s ABN here if you know it.' })
  })

  it('states the 30-day rule, that the app lodges nothing, that a complaint can be withdrawn, and the dispute schemes', () => {
    expect(auOaicComplaint.notes(30)).toEqual({
      rule: 'You must complain to the organisation first and give it at least 30 days. If it does not respond within 30 days, or you are not happy with its response, you can lodge a complaint with the OAIC.',
      lodgesNothing:
        'This app lodges nothing. It lays out what the OAIC says a complaint must include, for you to paste into the OAIC’s own form and lodge yourself.',
      withdraw: 'You can withdraw your complaint at any time.',
      schemes:
        'For some industries (energy and water, financial services, telecommunications, public transport in Victoria, tolling) an external dispute resolution scheme may have to be tried before the OAIC.',
    })
  })

  it('writes nothing for a kind of request it has no words for', () => {
    expect(auOaicComplaint.render({ ...input, kind: 'source' })).toBeNull()
  })

  it('never calls the request a deletion or erasure', () => {
    for (const kind of ['stop_marketing', 'access', 'correction']) {
      const text = auOaicComplaint.render({ ...input, kind })!.map((item) => `${item.heading}\n${item.text}`).join('\n')
      expect(text).not.toMatch(/delet|eras/i)
    }
    expect(Object.values(auOaicComplaint.notes(30)).join('\n')).not.toMatch(/delet|eras/i)
  })
})
