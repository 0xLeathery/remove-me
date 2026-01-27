import type { DiscoveredBroker } from './types'

/**
 * Serper API response interface
 * https://serper.dev/
 */
interface SerperResult {
  organic: Array<{
    title: string
    link: string
    snippet: string
    position: number
  }>
  searchParameters?: {
    q: string
    num: number
  }
}

/**
 * Input for broker discovery
 */
export interface DiscoveryInput {
  firstName: string
  lastName: string
  city?: string
  state?: string
}

/**
 * Keywords that indicate a people search or data broker result
 */
const PEOPLE_SEARCH_INDICATORS = [
  // Contact info
  'phone',
  'address',
  'email',
  'contact info',
  // Personal info
  'age',
  'relatives',
  'associates',
  'neighbors',
  'family members',
  // Record types
  'background',
  'records',
  'public records',
  'court records',
  'criminal',
  'arrest',
  'property',
  // Service types
  'people search',
  'find people',
  'lookup',
  'search results',
  'profile',
  'report',
  // Site indicators
  'view full report',
  'see full profile',
  'unlock report',
  'background check',
]

/**
 * Checks if a search result appears to be from a people search site
 * Uses keyword matching on title and snippet
 */
export function isPeopleSearchResult(result: {
  title: string
  snippet: string
}): boolean {
  const text = `${result.title} ${result.snippet}`.toLowerCase()

  return PEOPLE_SEARCH_INDICATORS.some(indicator =>
    text.includes(indicator.toLowerCase())
  )
}

/**
 * Extracts domain from a URL, removing www. prefix
 */
function extractDomain(url: string): string {
  try {
    const urlObj = new URL(url)
    return urlObj.hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return ''
  }
}

/**
 * Deduplicates discovered brokers by domain
 * Keeps the first occurrence of each domain
 */
export function deduplicateByDomain(
  brokers: DiscoveredBroker[]
): DiscoveredBroker[] {
  const seen = new Set<string>()
  const unique: DiscoveredBroker[] = []

  for (const broker of brokers) {
    if (!seen.has(broker.domain)) {
      seen.add(broker.domain)
      unique.push(broker)
    }
  }

  return unique
}

/**
 * Fetches search results from Serper API
 * Returns empty array on error (graceful failure)
 */
async function fetchSerperResults(query: string): Promise<SerperResult['organic']> {
  const apiKey = process.env.SERPER_API_KEY

  if (!apiKey) {
    console.warn('SERPER_API_KEY not set. Broker discovery disabled.')
    return []
  }

  try {
    const response = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        q: query,
        num: 20,
      }),
    })

    if (!response.ok) {
      console.error(`Serper API error: ${response.status} ${response.statusText}`)
      return []
    }

    const data: SerperResult = await response.json()
    return data.organic ?? []
  } catch (error) {
    console.error('Serper API request failed:', error)
    return []
  }
}

/**
 * Discovers data brokers that may have the user's information
 * Uses Serper API to search for the user's name and find people search results
 *
 * IMPORTANT:
 * - This function is server-side only (uses process.env)
 * - Call from API routes, not client components
 * - Consider caching results (7-day TTL recommended)
 * - Use in background jobs, not on every page load
 * - Serper free tier: 2,500 queries/month
 *
 * @param input - User's name and optional location
 * @param existingDomains - Set of known broker domains to exclude
 * @returns Array of discovered brokers
 */
export async function discoverBrokers(
  input: DiscoveryInput,
  existingDomains: Set<string> = new Set()
): Promise<DiscoveredBroker[]> {
  const { firstName, lastName, city, state } = input
  const fullName = `"${firstName} ${lastName}"`

  // Build location string if provided
  const location = [city, state].filter(Boolean).join(' ')

  // Construct search queries
  const queries = [
    // Exposure search - find where user's info appears
    `${fullName} ${location} address phone`.trim(),
    // Broker search - find people search results
    `${fullName} people search`.trim(),
  ]

  // Fetch results from all queries
  const allResults: DiscoveredBroker[] = []
  const foundAt = new Date().toISOString()

  for (const query of queries) {
    const results = await fetchSerperResults(query)

    for (const result of results) {
      // Skip results that don't look like people search sites
      if (!isPeopleSearchResult(result)) {
        continue
      }

      // Extract domain
      const domain = extractDomain(result.link)
      if (!domain) {
        continue
      }

      // Skip if domain already known
      if (existingDomains.has(domain)) {
        continue
      }

      allResults.push({
        domain,
        url: result.link,
        title: result.title,
        snippet: result.snippet,
        foundAt,
      })
    }
  }

  // Deduplicate by domain
  return deduplicateByDomain(allResults)
}

/**
 * Common people search domains for quick filtering
 * Useful for identifying known data brokers without API call
 */
export const KNOWN_PEOPLE_SEARCH_DOMAINS = [
  'spokeo.com',
  'whitepages.com',
  'beenverified.com',
  'intelius.com',
  'peoplefinder.com',
  'truepeoplesearch.com',
  'fastpeoplesearch.com',
  'radaris.com',
  'mylife.com',
  'instantcheckmate.com',
  'thatsthem.com',
  'truthfinder.com',
  'nuwber.com',
  'peekyou.com',
  'familytreenow.com',
  'zabasearch.com',
  'usphonebook.com',
] as const

/**
 * Checks if a URL is from a known people search domain
 */
export function isKnownPeopleSearchDomain(url: string): boolean {
  const domain = extractDomain(url)
  return KNOWN_PEOPLE_SEARCH_DOMAINS.some(
    known => domain === known || domain.endsWith(`.${known}`)
  )
}
