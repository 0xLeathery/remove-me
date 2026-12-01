import { describe, expect, it } from 'vitest'
import { stillDisclosed } from '../as-sent'
import { auApp7 } from '../templates/au-app7'
import { auComplaint } from '../templates/au-complaint'

const NAME = { label: 'Name', value: 'Zebediah Quartermaine' }
const FORMER = { label: 'Former name', value: 'Zebediah Ashgrove' }
const EMAIL = { label: 'Email', value: 'zeb.quartermaine@example.test' }
const OTHER_EMAIL = { label: 'Other email', value: 'zq.old@example.test' }
const PHONE = { label: 'Phone', value: '+61 491 570 156' }
const ADDRESS = { label: 'Address', value: '12 Banksia Street, Paddington QLD 4064, Australia' }
const ALL = [NAME, FORMER, EMAIL, OTHER_EMAIL, PHONE, ADDRESS]

/** The stop-marketing letter as the template writes it, with every detail. */
const LETTER = auApp7.render({
  ref: 'RM-7F3K2Q',
  date: '2026-12-01',
  recipientName: 'Example Data Pty Ltd',
  fullName: NAME.value,
  contactEmail: EMAIL.value,
  identifiers: ALL,
  responseDays: 30,
}).body

const labels = (text: string, details = ALL) => stillDisclosed(text, details).map((detail) => detail.label)

function without(text: string, line: string): string {
  expect(text).toContain(line)
  return text.replace(line, '')
}

describe('stillDisclosed', () => {
  it('keeps every detail of a letter sent as the template wrote it, in the same order', () => {
    expect(stillDisclosed(LETTER, ALL)).toEqual(ALL)
  })

  it('drops the address when its line was taken out of the letter, and keeps the rest', () => {
    const sent = without(LETTER, `Address: ${ADDRESS.value}\n`)
    expect(stillDisclosed(sent, ALL)).toEqual([NAME, FORMER, EMAIL, OTHER_EMAIL, PHONE])
  })

  it('drops a phone number, another email or a former name that was taken out', () => {
    expect(labels(without(LETTER, `Phone: ${PHONE.value}\n`))).not.toContain('Phone')
    expect(labels(without(LETTER, `Other email: ${OTHER_EMAIL.value}\n`))).not.toContain('Other email')
    expect(labels(without(LETTER, `Former name: ${FORMER.value}\n`))).not.toContain('Former name')
  })

  it('holds the name and the contact email to the same rule', () => {
    // The name is also the sign-off: taking out its line alone leaves it in the letter.
    expect(labels(without(LETTER, `Name: ${NAME.value}\n`))).toContain('Name')
    expect(labels(LETTER.replaceAll(NAME.value, 'Z. Q.'))).not.toContain('Name')
    // The letter also asks for the answer at the contact email: its line alone is not all of it.
    expect(labels(without(LETTER, `Email: ${EMAIL.value}\n`))).toContain('Email')
    expect(labels(LETTER.replaceAll(EMAIL.value, 'the address this comes from'))).not.toContain('Email')
  })

  it('still finds a detail whose label was changed or removed: the value is what counts', () => {
    const sent = LETTER.replace(`Address: ${ADDRESS.value}`, `I live at ${ADDRESS.value}.`).replace(
      `Phone: ${PHONE.value}`,
      PHONE.value
    )
    expect(stillDisclosed(sent, ALL)).toEqual(ALL)
  })

  it('is not put off by line wrapping, extra spaces or capitals', () => {
    const wrapped = LETTER.replace(ADDRESS.value, '12 Banksia Street,\n  Paddington   QLD 4064,\r\nAustralia')
      .replace(NAME.value, 'ZEBEDIAH\nQUARTERMAINE')
      .replace(EMAIL.value, 'Zeb.Quartermaine@Example.Test')
      .replace(FORMER.value, 'Zebediah Ashgrove')
    expect(stillDisclosed(wrapped, ALL)).toEqual(ALL)
  })

  it('finds an address written as lines without its commas', () => {
    const sent = LETTER.replace(ADDRESS.value, '\n12 Banksia Street\nPaddington QLD 4064\nAustralia')
    expect(labels(sent)).toContain('Address')
  })

  it('needs every line of an address: part of one is not the address', () => {
    // The street is gone; the suburb and the country are still there.
    expect(labels(LETTER.replace('12 Banksia Street, ', ''))).not.toContain('Address')
    // The country alone appears in every letter about Australian law. It is not an address.
    expect(labels(LETTER.replace(ADDRESS.value, 'Australia'))).not.toContain('Address')
    expect(labels(LETTER.replace('12 Banksia Street', '112 Banksia Street'))).not.toContain('Address')
  })

  it.each([
    ['as the template wrote it', '+61 491 570 156'],
    ['without spaces', '+61491570156'],
    ['with other punctuation', '+61 (491) 570-156'],
    ['the way it is dialled at home', '0491 570 156'],
    ['with the international prefix dialled', '0061 491 570 156'],
    ['wrapped across two lines', '+61 491\n570 156'],
  ])('finds a phone number written %s', (_how, written) => {
    expect(labels(LETTER.replace(PHONE.value, written))).toContain('Phone')
  })

  it.each([
    ['another number', '+61 491 570 157'],
    ['the number inside a longer one', '+61 491 570 1560'],
    ['the same digits under another country code', '+62 491 570 156'],
    ['its last digits only', '570 156'],
  ])('does not take %s for the phone number', (_what, written) => {
    expect(labels(LETTER.replace(PHONE.value, written))).not.toContain('Phone')
  })

  it('finds a phone number that follows other digits on the line before', () => {
    const sent = LETTER.replace(`Phone: ${PHONE.value}`, 'Customer number 2024\n0491 570 156')
    expect(labels(sent)).toContain('Phone')
  })

  it('does not take one email address for another that ends or starts the same way', () => {
    const details = [NAME, { label: 'Email', value: 'q@example.test' }]
    const text = 'Name: Zebediah Quartermaine\nEmail: zq@example.test\n\nYours faithfully,\nZebediah Quartermaine'
    expect(labels(text, details)).toEqual(['Name'])
    expect(labels(text.replace('zq@example.test', 'q@example.test.au'), details)).toEqual(['Name'])
    // At the end of a sentence it is still the address.
    expect(labels(text.replace('Email: zq@example.test', 'Write to q@example.test.'), details)).toEqual(['Name', 'Email'])
  })

  it('does not take a longer name for the name', () => {
    const details = [{ label: 'Former name', value: 'Ann Lee' }]
    expect(labels('Formerly Joann Lee', details)).toEqual([])
    expect(labels('Formerly Ann Leeson', details)).toEqual([])
    expect(labels('Formerly Ann Lee, of Perth', details)).toEqual(['Former name'])
  })

  it('reads the subject as part of what is sent', () => {
    expect(labels(`Request from ${NAME.value}\n\nPlease stop.`, [NAME])).toEqual(['Name'])
  })

  it('keeps nothing of a letter that was replaced by other words', () => {
    expect(stillDisclosed('To whom it may concern,\n\nStop it.\n\nZ', ALL)).toEqual([])
  })

  it('keeps a detail with no value out, and does not fail on odd ones', () => {
    expect(stillDisclosed(LETTER, [{ label: 'Phone', value: '' }, { label: 'Address', value: ' , ' }, NAME])).toEqual([NAME])
    expect(labels('Call 12345 anytime', [{ label: 'Phone', value: '12345' }])).toEqual(['Phone'])
    expect(labels('Name: A (B) [C]', [{ label: 'Name', value: 'A (B) [C]' }])).toEqual(['Name'])
  })

  it('applies to the details block of a complaint the same way', () => {
    const complaint = auComplaint.render({
      ref: 'RM-7F3K2Q',
      date: '2026-12-01',
      recipientName: 'Example Data Pty Ltd',
      fullName: NAME.value,
      contactEmail: EMAIL.value,
      identifiers: [NAME, EMAIL, PHONE, ADDRESS],
      kind: 'stop_marketing',
      sentDate: '2026-10-31',
      basis: { type: 'no_response', daysPassed: 30 },
      responseDays: 30,
    })!.body
    expect(stillDisclosed(complaint, [NAME, EMAIL, PHONE, ADDRESS])).toEqual([NAME, EMAIL, PHONE, ADDRESS])
    // The complaint also asks for the reply at the contact email: taking out its line leaves it in the text.
    const edited = without(without(complaint, `Phone: ${PHONE.value}\n`), `Email: ${EMAIL.value}\n`)
    expect(stillDisclosed(edited, [NAME, EMAIL, PHONE, ADDRESS])).toEqual([NAME, EMAIL, ADDRESS])
  })
})
