/**
 * Reference codes for requests, for example `RM-7F3K2Q`.
 *
 * The code goes in the letter so a reply can be matched to its request. It
 * is random and says nothing about the person. Uniqueness is enforced by
 * the `requests.ref_token` column; callers retry on a clash.
 */
import { randomInt } from 'node:crypto'

// No 0, 1, O, I or L: they are easily misread in a typed or handwritten reply.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const LENGTH = 6

export const REF_PATTERN = /^RM-[2-9A-HJKMNP-Z]{6}$/

export function generateRef(): string {
  let code = ''
  for (let i = 0; i < LENGTH; i += 1) code += ALPHABET[randomInt(ALPHABET.length)]
  return `RM-${code}`
}
