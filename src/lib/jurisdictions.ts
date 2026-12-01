/**
 * Where a person lives, as far as the law that applies to their requests is
 * concerned. Stored on the profile as a code such as `AU-QLD`.
 *
 * Australia is the only country supported so far.
 */

export interface Region {
  code: string
  name: string
}

export interface Country {
  code: string
  name: string
  /** What this country calls its regions, for the form label. */
  regionLabel: string
  regions: readonly Region[]
}

export const COUNTRIES: readonly Country[] = [
  {
    code: 'AU',
    name: 'Australia',
    regionLabel: 'State or territory',
    regions: [
      { code: 'ACT', name: 'Australian Capital Territory' },
      { code: 'NSW', name: 'New South Wales' },
      { code: 'NT', name: 'Northern Territory' },
      { code: 'QLD', name: 'Queensland' },
      { code: 'SA', name: 'South Australia' },
      { code: 'TAS', name: 'Tasmania' },
      { code: 'VIC', name: 'Victoria' },
      { code: 'WA', name: 'Western Australia' },
    ],
  },
]

export const DEFAULT_COUNTRY = 'AU'

export function regionsOf(country: string): readonly Region[] {
  return COUNTRIES.find((item) => item.code === country)?.regions ?? []
}

/** `AU` + `QLD` → `AU-QLD`, or `null` when the pair is not known. */
export function toJurisdiction(country: string, region: string): string | null {
  return regionsOf(country).some((item) => item.code === region) ? `${country}-${region}` : null
}

/** `AU-QLD` → `{ country: 'AU', region: 'QLD' }`, or `null` when not known. */
export function splitJurisdiction(jurisdiction: string): { country: string; region: string } | null {
  const [country, region] = jurisdiction.split('-')
  if (!country || !region || toJurisdiction(country, region) !== jurisdiction) return null
  return { country, region }
}

/** `AU-QLD` → `Queensland, Australia`. Unknown codes are returned as they are. */
export function describeJurisdiction(jurisdiction: string): string {
  const split = splitJurisdiction(jurisdiction)
  if (!split) return jurisdiction
  const country = COUNTRIES.find((item) => item.code === split.country)
  const region = country?.regions.find((item) => item.code === split.region)
  return country && region ? `${region.name}, ${country.name}` : jurisdiction
}
