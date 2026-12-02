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

  it('always keeps the name and the contact email: they identify the sender, whatever the text says', () => {
    // The letter is signed by this person and sent from this mailbox. However the name is
    // written in it (initials, another order, a curly apostrophe, not at all), the broker has both.
    expect(labels(without(LETTER, `Name: ${NAME.value}\n`))).toContain('Name')
    expect(labels(LETTER.replaceAll(NAME.value, 'Z. Q.'))).toEqual(ALL.map((detail) => detail.label))
    expect(labels(LETTER.replaceAll(NAME.value, 'Quartermaine, Zebediah'))).toContain('Name')
    expect(labels(LETTER.replaceAll(NAME.value, ''))).toContain('Name')
    expect(labels(without(LETTER, `Email: ${EMAIL.value}\n`))).toContain('Email')
    expect(labels(LETTER.replaceAll(EMAIL.value, 'the address this comes from'))).toEqual(ALL.map((detail) => detail.label))
    // Even of a letter replaced by other words, these two stay on the record.
    expect(stillDisclosed('To whom it may concern,\n\nStop it.\n\nZ', ALL)).toEqual([NAME, EMAIL])
  })

  it('keeps the name of a person whose name has an apostrophe the mail program made curly', () => {
    const name = { label: 'Name', value: 'Saoirse O\'Malley-Quartermaine' }
    const letter = LETTER.replaceAll(NAME.value, 'Saoirse O’Malley‑Quartermaine')
    expect(stillDisclosed(letter, [name, FORMER, EMAIL, OTHER_EMAIL, PHONE, ADDRESS])).toEqual([
      name,
      FORMER,
      EMAIL,
      OTHER_EMAIL,
      PHONE,
      ADDRESS,
    ])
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

  describe('an address is carried when its first line and its postcode are both in the text', () => {
    const address = (written: string) => labels(LETTER.replace(ADDRESS.value, written))

    it.each([
      ['“, Australia” taken off the line', '12 Banksia Street, Paddington QLD 4064'],
      ['a comma added', '12 Banksia Street, Paddington, QLD 4064, Australia'],
      ['a comma added inside the street line', '12, Banksia Street, Paddington QLD 4064, Australia'],
      ['its commas taken out', '12 Banksia Street Paddington QLD 4064 Australia'],
      ['wrapped over three lines without commas', '12 Banksia Street\nPaddington QLD 4064\nAustralia'],
      ['lower case with doubled spaces', '12  banksia  street,  paddington  qld  4064,  australia'],
      ['the state written out', '12 Banksia Street, Paddington, Queensland 4064, Australia'],
      ['the state and the country left out', '12 Banksia Street, Paddington 4064'],
      ['the postcode before the suburb', '12 Banksia Street, 4064 Paddington'],
      ['a full stop after it', 'I live at 12 Banksia Street, Paddington QLD 4064.'],
    ])('still there with %s', (_how, written) => {
      expect(address(written)).toEqual(ALL.map((detail) => detail.label))
    })

    it.each([
      ['the street line taken out', 'Paddington QLD 4064, Australia'],
      ['the whole address taken out', ''],
      ['the country alone left (it is in every letter about Australian law)', 'Australia'],
      ['another street number', '112 Banksia Street, Paddington QLD 4064, Australia'],
      ['another street', '14 Wombat Road, Paddington QLD 4064, Australia'],
      ['the postcode taken out', '12 Banksia Street, Paddington QLD, Australia'],
      ['another postcode', '12 Banksia Street, Paddington QLD 4065, Australia'],
      ['the postcode inside a longer number', '12 Banksia Street, Paddington QLD 40641, Australia'],
    ])('not there with %s', (_how, written) => {
      expect(address(written)).toEqual(['Name', 'Former name', 'Email', 'Other email', 'Phone'])
    })

    it('takes the first line and the suburb for an address that has no postcode', () => {
      const noPostcode = { label: 'Address', value: '3 Harbour Row, Kinsale Cork, Ireland' }
      const letter = (written: string) => labels(`Address: ${written}\n\nYours faithfully`, [noPostcode])
      expect(letter('3 Harbour Row, Kinsale Cork, Ireland')).toEqual(['Address'])
      // The county and the country do not decide it.
      expect(letter('3 Harbour Row, Kinsale')).toEqual(['Address'])
      expect(letter('3 Harbour Row\nKinsale, Co. Cork')).toEqual(['Address'])
      expect(letter('Kinsale Cork, Ireland')).toEqual([])
      expect(letter('3 Harbour Row, Ireland')).toEqual([])
    })

    it('reads a postcode of two parts, and a second address line, from the address as the profile writes it', () => {
      const flat = { label: 'Address', value: 'Flat 2, 9 Quay Street, Bristol BS1 4DJ, United Kingdom' }
      const letter = (written: string) => labels(`Address: ${written}`, [flat])
      expect(letter('Flat 2, 9 Quay Street, Bristol BS1 4DJ')).toEqual(['Address'])
      expect(letter('Flat 2, 9 Quay Street, Bristol, BS1 4DJ, UK')).toEqual(['Address'])
      // Half of the postcode is not the postcode, and without the first line it is not this address.
      expect(letter('Flat 2, 9 Quay Street, Bristol BS1')).toEqual([])
      expect(letter('9 Quay Street, Bristol BS1 4DJ')).toEqual([])
    })

    it('counts a removed address as still there when its first line and postcode are inside a longer one that stayed', () => {
      // Two addresses were on the list. The person takes the shorter one's line out; the other,
      // still in the letter, holds the same street line and postcode. The text does still give
      // "12 Banksia Street … 4064", so the rule keeps both on the record. Known and accepted:
      // telling the two apart would mean deciding which words of the letter belong to which detail.
      const longer = { label: 'Address', value: 'Unit 5, 12 Banksia Street, Paddington QLD 4064, Australia' }
      const details = [NAME, EMAIL, ADDRESS, longer]
      const letter = `Name: ${NAME.value}\nEmail: ${EMAIL.value}\nAddress: ${ADDRESS.value}\nAddress: ${longer.value}\n`
      expect(stillDisclosed(without(letter, `Address: ${ADDRESS.value}\n`), details)).toEqual(details)
      // The other way round, the longer one is dropped: its own first line is gone.
      expect(stillDisclosed(without(letter, `Address: ${longer.value}\n`), details)).toEqual([NAME, EMAIL, ADDRESS])
    })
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

  describe('an address sealed with its own first line (letters written since M4)', () => {
    // "Unit 3, 7 Wattle Lane" is one first line, with a comma in it. Read from the one-line
    // form, the first line was taken to be "Unit 3".
    const UNIT = {
      label: 'Address',
      value: 'Unit 3, 7 Wattle Lane, Newtown NSW 2042, Australia',
      address: { line1: 'Unit 3, 7 Wattle Lane', locality: 'Newtown', postcode: '2042' },
    }
    const letter = (written: string, detail: { label: string; value: string } = UNIT) =>
      labels(`Name: ${NAME.value}\nAddress: ${written}\n\nYours faithfully`, [detail])

    it.each([
      ['as the letter wrote it', 'Unit 3, 7 Wattle Lane, Newtown NSW 2042, Australia'],
      ['the comma inside the first line taken out', 'Unit 3 7 Wattle Lane, Newtown NSW 2042'],
      ['the country and the state taken off', 'Unit 3, 7 Wattle Lane, Newtown 2042'],
      ['wrapped over lines, in capitals', 'UNIT 3\n7 WATTLE LANE\nNEWTOWN NSW 2042'],
    ])('is still there with %s', (_how, written) => {
      expect(letter(written)).toEqual(['Address'])
    })

    it.each([
      ['the street taken out, the unit left', 'Unit 3, Newtown NSW 2042, Australia'],
      ['the unit taken out, the street left', '7 Wattle Lane, Newtown NSW 2042, Australia'],
      ['another unit', 'Unit 4, 7 Wattle Lane, Newtown NSW 2042, Australia'],
      ['another street number', 'Unit 3, 17 Wattle Lane, Newtown NSW 2042, Australia'],
      ['the first line written another way', '3/7 Wattle Lane, Newtown NSW 2042, Australia'],
      ['the postcode taken out', 'Unit 3, 7 Wattle Lane, Newtown NSW, Australia'],
      ['the whole address taken out', ''],
    ])('is not there with %s', (_how, written) => {
      expect(letter(written)).toEqual([])
    })

    it('is what tells it from the same value without one: an older record is read from its one line, as before', () => {
      const older = { label: UNIT.label, value: UNIT.value }
      // With the street taken out and the unit left: the older reading takes "Unit 3" for the first line.
      expect(letter('Unit 3, Newtown NSW 2042, Australia', older)).toEqual(['Address'])
      expect(letter('Unit 3, Newtown NSW 2042, Australia', UNIT)).toEqual([])
      // And both agree on an address whose first line has no comma.
      const plainLine = { ...ADDRESS, address: { line1: '12 Banksia Street', locality: 'Paddington', postcode: '4064' } }
      for (const written of ['12 Banksia Street, Paddington QLD 4064', 'Paddington QLD 4064, Australia', '12 Banksia Street, Paddington']) {
        expect(letter(written, plainLine), written).toEqual(letter(written, ADDRESS))
      }
    })

    it('does not let a second line, the state or the country decide', () => {
      const flat = {
        label: 'Address',
        value: '9 Quay Street, Flat 2, Bristol BS1 4DJ, United Kingdom',
        address: { line1: '9 Quay Street', locality: 'Bristol', postcode: 'BS1 4DJ' },
      }
      expect(letter('9 Quay Street, Bristol BS1 4DJ', flat)).toEqual(['Address'])
      expect(letter('Flat 2, Bristol BS1 4DJ', flat)).toEqual([])
      expect(letter('9 Quay Street, Flat 2, Bristol BS1', flat)).toEqual([])
    })

    it('takes the first line and the first word of the place when the address has no postcode', () => {
      const noPostcode = {
        label: 'Address',
        value: 'The Old Forge, Mill Lane, Kinsale Cork, Ireland',
        address: { line1: 'The Old Forge, Mill Lane', locality: 'Kinsale Cork' },
      }
      expect(letter('The Old Forge, Mill Lane, Kinsale', noPostcode)).toEqual(['Address'])
      expect(letter('The Old Forge, Kinsale Cork, Ireland', noPostcode)).toEqual([])
      expect(letter('The Old Forge, Mill Lane, Ireland', noPostcode)).toEqual([])
    })

    it('keeps the structure on the details it gives back, so a complaint is judged the same way', () => {
      const kept = stillDisclosed(`Address: ${UNIT.value}`, [UNIT])
      expect(kept).toEqual([UNIT])
      expect(stillDisclosed('Address: Unit 3, Newtown NSW 2042', kept)).toEqual([])
    })

    it('falls back to the one line when the structure holds no first line', () => {
      const odd = { ...UNIT, address: { line1: '  ', locality: '' } }
      expect(letter('Unit 3, Newtown NSW 2042, Australia', odd)).toEqual(['Address'])
    })
  })

  it('finds a phone number that follows other digits on the line before', () => {
    const sent = LETTER.replace(`Phone: ${PHONE.value}`, 'Customer number 2024\n0491 570 156')
    expect(labels(sent)).toContain('Phone')
  })

  it('matches another email on the address, whatever its capitals, and not on one that ends or starts the same way', () => {
    const details = [NAME, { label: 'Other email', value: 'q@example.test' }]
    const text = 'Name: Zebediah Quartermaine\nOther email: zq@example.test\n\nYours faithfully,\nZebediah Quartermaine'
    expect(labels(text, details)).toEqual(['Name'])
    expect(labels(text.replace('zq@example.test', 'q@example.test.au'), details)).toEqual(['Name'])
    expect(labels(text.replace('zq@example.test', 'Q@Example.TEST'), details)).toEqual(['Name', 'Other email'])
    // At the end of a sentence it is still the address.
    expect(labels(text.replace('Other email: zq@example.test', 'Write to q@example.test.'), details)).toEqual([
      'Name',
      'Other email',
    ])
  })

  it('matches a former name on its words in order, whatever the capitals and the kind of apostrophe or hyphen', () => {
    const former = [{ label: 'Former name', value: 'Saoirse O\'Malley-Ashgrove' }]
    for (const written of [
      'Saoirse O\'Malley-Ashgrove',
      'Saoirse O’Malley-Ashgrove',
      'Saoirse OʼMalley‐Ashgrove',
      'SAOIRSE O’MALLEY–ASHGROVE',
      'saoirse\no’malley‑ashgrove',
    ]) {
      expect(labels(`Former name: ${written}`, former), written).toEqual(['Former name'])
    }
    // Other words, another order, or part of the name: not this name.
    for (const written of ['Saoirse Ashgrove', 'O’Malley-Ashgrove, Saoirse', 'Saoirse O’Malley', 'Saoirse O’Malley-Ashgroves']) {
      expect(labels(`Former name: ${written}`, former), written).toEqual([])
    }
  })

  it('does not take a longer name for a former name', () => {
    const details = [{ label: 'Former name', value: 'Ann Lee' }]
    expect(labels('Formerly Joann Lee', details)).toEqual([])
    expect(labels('Formerly Ann Leeson', details)).toEqual([])
    expect(labels('Formerly Ann Lee, of Perth', details)).toEqual(['Former name'])
  })

  it('reads the subject as part of what is sent', () => {
    expect(labels(`Request from ${FORMER.value}\n\nPlease stop.`, [FORMER])).toEqual(['Former name'])
  })

  it('keeps only the sender of a letter that was replaced by other words', () => {
    expect(stillDisclosed('To whom it may concern,\n\nStop it.\n\nZ', ALL)).toEqual([NAME, EMAIL])
  })

  it('keeps a detail with no value out, and does not fail on odd ones', () => {
    expect(
      stillDisclosed(LETTER, [{ label: 'Phone', value: '' }, { label: 'Address', value: ' , ' }, { label: 'Former name', value: ' ' }, NAME])
    ).toEqual([NAME])
    expect(labels('Call 12345 anytime', [{ label: 'Phone', value: '12345' }])).toEqual(['Phone'])
    expect(labels('Formerly: A (B) [C]', [{ label: 'Former name', value: 'A (B) [C]' }])).toEqual(['Former name'])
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
