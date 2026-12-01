/**
 * Turning stored details into text for the screen and for letters.
 */
import { countryName } from '@/lib/countries'
import type { Address, ProfileName } from './types'

/** `Zebediah Quartermaine`, with the middle name between when there is one. */
export function fullName(name: ProfileName): string {
  return [name.firstName, name.middleName, name.lastName].filter(Boolean).join(' ')
}

/**
 * An address as lines, the way it is written on an envelope:
 *
 *   12 Banksia Street
 *   Paddington QLD 4064
 *   Australia
 */
export function addressLines(address: Address): string[] {
  const place = [address.locality, address.region, address.postcode].filter(Boolean).join(' ')
  return [address.line1, address.line2, place, countryName(address.country)].filter(
    (line): line is string => Boolean(line)
  )
}

/** The same on one line: `12 Banksia Street, Paddington QLD 4064, Australia`. */
export function addressOneLine(address: Address): string {
  return addressLines(address).join(', ')
}
