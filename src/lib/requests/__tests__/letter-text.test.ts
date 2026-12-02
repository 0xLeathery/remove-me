import { describe, expect, it } from 'vitest'
import { hasVisibleText, letterText } from '../letter-text'

describe('hasVisibleText', () => {
  it('is false for nothing, for white space, and for characters that take no room on the page', () => {
    const blank = [
      '',
      ' ',
      ' \r\n\t\n ',
      '\u200B', // zero-width space
      '\uFEFF', // byte-order mark
      '\u00A0', // no-break space
      '\u200C\u200D', // zero-width non-joiner and joiner
      '\u2060', // word joiner
      '\u00AD', // soft hyphen
      '\u200E\u200F\u202A\u202E\u2066\u2069', // direction marks
      '\u3000\u2003\u202F', // other spaces
      '\u2028\u2029', // line and paragraph separators
      '\u115F\u1160\u3164\uFFA0', // Hangul fillers
      '\u2800', // braille blank
      '\u0000\u0007', // control characters
      '\uFE0F\u034F', // a variation selector and a combining joiner, with nothing to join
      ' \u200B\n\uFEFF\u00A0\u2060\u200D ',
    ]
    for (const text of blank) expect(hasVisibleText(text), JSON.stringify(text)).toBe(false)
  })

  it('is true as soon as there is one character to read', () => {
    for (const text of ['a', ' .\n', '\u200Bx\u200B', '\u00A0\u00E9', '\u4F60', '\u0645', '\uD83D\uDE42', '0']) {
      expect(hasVisibleText(text), JSON.stringify(text)).toBe(true)
    }
  })

  it('does not mind invisible characters inside real text', () => {
    // A zero-width non-joiner belongs in Persian words; a letter with one is still a letter.
    expect(hasVisibleText('\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645')).toBe(true)
  })
})

describe('letterText', () => {
  it('puts the subject above the body', () => {
    expect(letterText('A subject', 'The body.')).toBe('Subject: A subject\n\nThe body.')
  })
})
