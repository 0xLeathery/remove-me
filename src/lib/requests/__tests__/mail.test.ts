import { describe, expect, it } from 'vitest'
import { MAILTO_MAX_LENGTH, buildEml, emlFileName, mailtoLink } from '../mail'
import { auApp12 } from '../templates/au-app12'
import { auApp13 } from '../templates/au-app13'
import { auApp7 } from '../templates/au-app7'

const TO = 'customercomplaintsAU@equifax.com'
const SUBJECT = 'Request under Australian Privacy Principle 7 (ref RM-7F3K2Q)'
const BODY = 'Dear Privacy Officer,\n\nPlease stop & confirm: 100% = done?\n\nYours faithfully,\nZebediah Quartermaine'

/** Reads a mailto link back the way a mail app does. */
function readMailto(href: string) {
  const match = /^mailto:([^?]*)\?(.*)$/.exec(href)
  if (!match) throw new Error('not a mailto link')
  const fields = Object.fromEntries(
    match[2].split('&').map((pair) => {
      const [name, value] = pair.split('=')
      return [name, decodeURIComponent(value)]
    })
  )
  return { to: decodeURIComponent(match[1]), ...fields } as { to: string; subject: string; body: string }
}

function decodeQuotedPrintable(text: string): string {
  const joined = text.replace(/=\r\n/g, '')
  const bytes: number[] = []
  for (let i = 0; i < joined.length; i += 1) {
    if (joined[i] === '=') {
      bytes.push(parseInt(joined.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      bytes.push(joined.charCodeAt(i))
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

function decodeHeaderWords(value: string): string {
  return value
    .replace(/\?=\r\n (?==\?)/g, '?=')
    .replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_all, encoded: string) => Buffer.from(encoded, 'base64').toString('utf8'))
    .replace(/\r\n /g, ' ')
}

function readEml(eml: string) {
  const split = eml.indexOf('\r\n\r\n')
  const head = eml.slice(0, split)
  const headers: Record<string, string> = {}
  for (const line of head.split(/\r\n(?![ \t])/)) {
    const colon = line.indexOf(':')
    headers[line.slice(0, colon)] = line.slice(colon + 1).trim()
  }
  return { head, headers, rawBody: eml.slice(split + 4) }
}

describe('mailtoLink', () => {
  it('carries the recipient, the subject and the body when the whole link fits', () => {
    const link = mailtoLink(TO, SUBJECT, BODY)
    expect(link?.carriesBody).toBe(true)
    expect(readMailto(link!.href)).toEqual({ to: TO, subject: SUBJECT, body: BODY.replace(/\n/g, '\r\n') })
  })

  it('writes line breaks as CRLF and leaves nothing unescaped that could end a field', () => {
    expect(mailtoLink(TO, 'A & B = C?', 'One\nTwo\r\nThree # four')).toEqual({
      href: `mailto:${TO}?subject=A%20%26%20B%20%3D%20C%3F&body=One%0D%0ATwo%0D%0AThree%20%23%20four`,
      carriesSubject: true,
      carriesBody: true,
    })
  })

  it('keeps the recipient to one address', () => {
    expect(mailtoLink('a@example.test?cc=b@example.test', 'S', 'B')).toBeNull()
    expect(mailtoLink('a@example.test,b@example.test', 'S', 'B')).toBeNull()
    expect(mailtoLink('a@example.test\r\nBcc: b@example.test', 'S', 'B')).toBeNull()
    expect(mailtoLink('', 'S', 'B')).toBeNull()
  })

  it('carries the body up to 1,800 characters of link and not beyond', () => {
    expect(MAILTO_MAX_LENGTH).toBe(1800)
    const fixed = mailtoLink(TO, SUBJECT, '')!.href.length
    const fits = 'x'.repeat(MAILTO_MAX_LENGTH - fixed)
    expect(mailtoLink(TO, SUBJECT, fits)).toMatchObject({ carriesBody: true })
    expect(mailtoLink(TO, SUBJECT, fits)!.href).toHaveLength(1800)
    expect(mailtoLink(TO, SUBJECT, `${fits}x`)).toMatchObject({ carriesBody: false })
    // The limit is on the link as encoded: a space costs three characters.
    const spaces = ' '.repeat(Math.ceil((MAILTO_MAX_LENGTH - fixed) / 3) + 1)
    expect(mailtoLink(TO, SUBJECT, spaces)).toMatchObject({ carriesBody: false })
  })

  it('still carries the recipient and the subject, and nothing of the body, when the body does not fit', () => {
    const long = `Dear Privacy Officer,\n\n${'My address is 12 Banksia Street. '.repeat(80)}\n\nZebediah Quartermaine`
    const link = mailtoLink(TO, SUBJECT, long)
    expect(link).toEqual({
      href: `mailto:${TO}?subject=${encodeURIComponent(SUBJECT)}`,
      carriesSubject: true,
      carriesBody: false,
    })
    expect(link!.href).not.toMatch(/body=|Banksia|Zebediah|Quartermaine/)
    expect(link!.href.length).toBeLessThanOrEqual(MAILTO_MAX_LENGTH)
  })

  // The subject can be edited, up to 300 characters, and one character
  // outside ASCII costs up to nine in a link.
  it('carries the recipient only when even the link without the body is over the limit', () => {
    const subject = '\u8acb\u6c42'.repeat(150)
    expect(`mailto:${TO}?subject=${encodeURIComponent(subject)}`.length).toBeGreaterThan(MAILTO_MAX_LENGTH)

    for (const body of ['', 'Short.', BODY]) {
      const link = mailtoLink(TO, subject, body)
      expect(link).toEqual({ href: `mailto:${TO}`, carriesSubject: false, carriesBody: false })
      expect(link!.href.length).toBeLessThanOrEqual(MAILTO_MAX_LENGTH)
    }
  })

  it('checks the link without the body against the same 1,800 characters', () => {
    const fixed = `mailto:${TO}?subject=`.length
    const fits = 'x'.repeat(MAILTO_MAX_LENGTH - fixed)
    const long = 'A letter. '.repeat(300)
    expect(mailtoLink(TO, fits, long)).toEqual({
      href: `mailto:${TO}?subject=${fits}`,
      carriesSubject: true,
      carriesBody: false,
    })
    expect(mailtoLink(TO, fits, long)!.href).toHaveLength(MAILTO_MAX_LENGTH)
    expect(mailtoLink(TO, `${fits}x`, long)).toEqual({ href: `mailto:${TO}`, carriesSubject: false, carriesBody: false })
  })

  it('never returns a link over the limit, whatever the subject and body', () => {
    const subjects = ['S', SUBJECT, 'x'.repeat(300), '\u00e9'.repeat(300), '\u8acb'.repeat(300), '\ud83d\ude42'.repeat(150)]
    const bodies = ['', 'B', BODY, 'y'.repeat(1700), 'y'.repeat(20_000)]
    for (const subject of subjects) {
      for (const body of bodies) {
        expect(mailtoLink(TO, subject, body)!.href.length).toBeLessThanOrEqual(MAILTO_MAX_LENGTH)
      }
    }
  })

  // Why the link has to work without the body: the letters do not fit.
  it.each([
    ['au-app7', auApp7],
    ['au-app12', auApp12],
    ['au-app13', auApp13],
  ])('opens every letter as written (%s) with the recipient and subject only', (_id, template) => {
    const { subject, body } = template.render({
      ref: 'RM-7F3K2Q',
      date: '2026-12-01',
      recipientName: 'Equifax Australia Marketing Services Pty Limited',
      fullName: 'Zebediah Quartermaine',
      contactEmail: 'zeb.quartermaine@example.test',
      responseDays: 30,
      correction: 'You list my street number as 21. It should say 12.',
    })
    const link = mailtoLink(TO, subject, body)
    expect(link).toEqual({
      href: `mailto:${TO}?subject=${encodeURIComponent(subject)}`,
      carriesSubject: true,
      carriesBody: false,
    })
    // The subject names the request and its reference code, never the person.
    expect(decodeURIComponent(link!.href)).not.toMatch(/Zebediah|Quartermaine|example\.test|street number/)
  })
})

describe('buildEml', () => {
  it('writes an unsent plain-text message with the recipient and subject', () => {
    const { headers, head, rawBody } = readEml(buildEml({ to: TO, subject: SUBJECT, body: BODY }))
    expect(headers).toEqual({
      To: TO,
      Subject: SUBJECT,
      'X-Unsent': '1',
      'MIME-Version': '1.0',
      'Content-Type': 'text/plain; charset=UTF-8',
      'Content-Transfer-Encoding': 'quoted-printable',
    })
    // The mail app adds the sender and the date when the person sends it.
    expect(head).not.toMatch(/^(From|Date|Cc|Bcc):/im)
    expect(decodeQuotedPrintable(rawBody)).toBe(BODY.replace(/\n/g, '\r\n'))
  })

  it('keeps every line within the length mail allows', () => {
    const long = `${'A paragraph that goes on. '.repeat(40)}\nShort.`
    const eml = buildEml({ to: TO, subject: `${SUBJECT} ${'and more '.repeat(20)}`.trim(), body: long })
    for (const line of eml.split('\r\n')) expect(line.length).toBeLessThanOrEqual(76)
    const { headers, rawBody } = readEml(eml)
    expect(decodeHeaderWords(headers.Subject)).toBe(`${SUBJECT} ${'and more '.repeat(20)}`.trim())
    expect(decodeQuotedPrintable(rawBody)).toBe(long.replace(/\n/g, '\r\n'))
  })

  it('carries text outside ASCII in the subject and the body', () => {
    const subject = 'Demande d’accès — référence RM-7F3K2Q, s’il vous plaît, à propos de mes données'
    const body = 'Zoë Müller\n12 Rue de l’Église — naïve café ☕\nYours,\nZ'
    const eml = buildEml({ to: TO, subject, body })
    expect(/^[\x00-\x7f]*$/.test(eml)).toBe(true)
    const { headers, rawBody } = readEml(eml)
    expect(headers.Subject).toMatch(/^=\?UTF-8\?B\?/)
    expect(decodeHeaderWords(headers.Subject)).toBe(subject)
    expect(decodeQuotedPrintable(rawBody)).toBe(body.replace(/\n/g, '\r\n'))
  })

  it('protects white space at the end of a line and equals signs', () => {
    const body = 'Trailing space \nTab\t\n1 + 1 = 2'
    const { rawBody } = readEml(buildEml({ to: TO, subject: SUBJECT, body }))
    expect(rawBody).toBe('Trailing space=20\r\nTab=09\r\n1 + 1 =3D 2')
  })

  it('cannot be given a second header through the subject or the recipient', () => {
    const eml = buildEml({ to: TO, subject: 'Hello\r\nBcc: someone@example.test', body: 'B' })
    expect(readEml(eml).head).not.toMatch(/^Bcc:/m)
    expect(() => buildEml({ to: 'a@example.test\r\nBcc: b@example.test', subject: 'S', body: 'B' })).toThrow()
    expect(() => buildEml({ to: 'not an address', subject: 'S', body: 'B' })).toThrow()
  })
})

describe('emlFileName', () => {
  it('names the file after the reference, which says nothing about the person', () => {
    expect(emlFileName('RM-7F3K2Q')).toBe('request-RM-7F3K2Q.eml')
    expect(emlFileName('../../x y')).toBe('request-xy.eml')
  })

  it('names a complaint as one', () => {
    expect(emlFileName('RM-7F3K2Q', 'complaint')).toBe('complaint-RM-7F3K2Q.eml')
  })
})
