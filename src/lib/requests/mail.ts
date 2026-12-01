/**
 * Two ways to hand a finished letter to the person's own mail app. Both are
 * made in the browser from the subject and body on screen. Neither sends
 * anything, and nothing here touches the server.
 *
 * - `mailtoLink`: a `mailto:` link. It exists only as the `href` of a link
 *   the person clicks; the browser passes it to the mail app. It always
 *   carries the recipient and the subject, and the body only when the whole
 *   link is short enough to arrive whole.
 * - `buildEml`: the text of an `.eml` file, which mail apps open as an
 *   unsent message (`X-Unsent: 1`). Offered as a download, so the letter is
 *   never part of a URL.
 */

/**
 * The longest `mailto:` link that carries a letter. Mail apps and operating
 * systems cut longer links short without saying so, which would send half
 * a letter, so a longer letter is left out of the link altogether.
 */
export const MAILTO_MAX_LENGTH = 1800

/** One address, with nothing that could add a field to a link or a header. */
const SINGLE_ADDRESS = /^[^\s@,;:<>()"'\\?&=#%]+@[^\s@,;:<>()"'\\?&=#%]+$/

const CRLF = '\r\n'

function crlf(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n/g, CRLF)
}

export interface MailtoLink {
  /** The recipient and the subject, and the body when `carriesBody`. */
  href: string
  /**
   * False when the body was left out because the whole link would be longer
   * than `MAILTO_MAX_LENGTH`. The letter then has to reach the mail app
   * another way (the clipboard).
   */
  carriesBody: boolean
}

/**
 * A `mailto:` link to one recipient. It always carries the subject, which
 * names the request and its reference code and nothing about the person.
 * It carries the body too when the whole encoded link is at most
 * `MAILTO_MAX_LENGTH` characters.
 *
 * @returns `null` when `to` is not one plain address
 */
export function mailtoLink(to: string, subject: string, body: string): MailtoLink | null {
  if (!SINGLE_ADDRESS.test(to)) return null
  const opening = `mailto:${to}?subject=${encodeURIComponent(subject.replace(/[\r\n]+/g, ' '))}`
  const whole = `${opening}&body=${encodeURIComponent(crlf(body))}`
  return whole.length <= MAILTO_MAX_LENGTH ? { href: whole, carriesBody: true } : { href: opening, carriesBody: false }
}

const encoder = new TextEncoder()

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/**
 * A header value within 76 characters a line. Plain ASCII is folded at
 * spaces; anything else is written as RFC 2047 encoded words.
 */
function headerValue(name: string, value: string): string {
  const text = value.replace(/[\r\n]+/g, ' ').trim()
  const first = 76 - name.length - 2

  if (/^[\x20-\x7e]*$/.test(text)) {
    const lines: string[] = []
    let line = ''
    for (const word of text.split(' ')) {
      const room = lines.length === 0 ? first : 75
      if (line.length > 0 && line.length + 1 + word.length > room) {
        lines.push(line)
        line = word
      } else {
        line = line.length > 0 ? `${line} ${word}` : word
      }
    }
    lines.push(line)
    return lines.join(`${CRLF} `)
  }

  // Encoded words of at most 45 bytes each, never splitting a character.
  const words: string[] = []
  let chunk: number[] = []
  for (const character of text) {
    const bytes = encoder.encode(character)
    if (chunk.length + bytes.length > 45 || (words.length === 0 && chunk.length + bytes.length > 36)) {
      words.push(`=?UTF-8?B?${base64(Uint8Array.from(chunk))}?=`)
      chunk = []
    }
    chunk.push(...bytes)
  }
  if (chunk.length > 0) words.push(`=?UTF-8?B?${base64(Uint8Array.from(chunk))}?=`)
  return words.join(`${CRLF} `)
}

/** Quoted-printable (RFC 2045): readable for plain English, safe for anything. */
function quotedPrintable(text: string): string {
  return crlf(text)
    .split(CRLF)
    .map((line) => {
      const bytes = encoder.encode(line)
      const units: string[] = []
      bytes.forEach((byte, index) => {
        const last = index === bytes.length - 1
        const plain = (byte >= 33 && byte <= 126 && byte !== 61) || ((byte === 32 || byte === 9) && !last)
        units.push(plain ? String.fromCharCode(byte) : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`)
      })

      // Soft line breaks: at most 76 characters a line, the `=` included.
      const lines: string[] = []
      let current = ''
      for (const unit of units) {
        if (current.length + unit.length > 75) {
          lines.push(`${current}=`)
          current = ''
        }
        current += unit
      }
      lines.push(current)
      return lines.join(CRLF)
    })
    .join(CRLF)
}

/**
 * The text of an `.eml` file: an unsent plain-text message to `to`. There
 * is no sender and no date; the mail app adds both when the person sends it.
 *
 * @throws Error when `to` is not one plain address
 */
export function buildEml(message: { to: string; subject: string; body: string }): string {
  if (!SINGLE_ADDRESS.test(message.to)) throw new Error('The recipient is not a single email address')
  return [
    `To: ${message.to}`,
    `Subject: ${headerValue('Subject', message.subject)}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    quotedPrintable(message.body),
  ].join(CRLF)
}

/**
 * `request-RM-7F3K2Q.eml`, or `complaint-RM-7F3K2Q.eml` for a complaint.
 * The reference code says nothing about the person.
 */
export function emlFileName(ref: string, what: 'request' | 'complaint' = 'request'): string {
  return `${what}-${ref.replace(/[^A-Za-z0-9-]/g, '')}.eml`
}
