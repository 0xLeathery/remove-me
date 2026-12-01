/**
 * Host and Origin allow-listing for every request (used by `src/proxy.ts`).
 *
 * The app listens on the loopback interface, but a web page on any site can
 * still make the user's browser send requests to it. Two checks close that:
 *
 * - Host: must be a loopback name (or one the operator listed). This defeats
 *   DNS rebinding, where an attacker's domain is made to resolve to
 *   127.0.0.1 so that their page becomes "same-origin" with the app.
 * - Origin: for anything other than GET and HEAD, an `Origin` header, when
 *   present, must name the same host and port as `Host`. This rejects
 *   cross-site form posts and fetches.
 *
 * Pure functions, no state, no access to the vault.
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const SAFE_METHODS = new Set(['GET', 'HEAD'])
const HOST_PATTERN = /^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?$/

export interface GuardInput {
  method: string
  /** The `Host` header, or `null` when absent. */
  host: string | null
  /** The `Origin` header, or `null` when absent. */
  origin: string | null
  /** Extra host names the operator allows (lower case, no port). */
  allowedHosts: readonly string[]
}

export type GuardResult = { allowed: true } | { allowed: false; reason: string }

/** Reads `REMOVE_ME_ALLOWED_HOSTS`: a comma-separated list of host names. */
export function parseAllowedHosts(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0)
}

/** Splits a Host header into name and port. `null` when it is not a plain host[:port]. */
function parseHost(host: string): { name: string; port: string | null } | null {
  const match = HOST_PATTERN.exec(host.trim().toLowerCase())
  if (!match) return null
  return { name: match[1], port: match[2] ?? null }
}

function originMatchesHost(origin: string, host: { name: string; port: string | null }): boolean {
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.hostname.toLowerCase() !== host.name) return false

  const defaultPort = url.protocol === 'https:' ? '443' : '80'
  return (url.port || defaultPort) === (host.port ?? defaultPort)
}

/** Decides whether a request may proceed. */
export function checkRequest(input: GuardInput): GuardResult {
  const host = input.host === null ? null : parseHost(input.host)
  if (!host) return { allowed: false, reason: 'Host header missing or malformed' }

  if (!LOOPBACK_HOSTS.has(host.name) && !input.allowedHosts.includes(host.name)) {
    return { allowed: false, reason: 'Host not allowed' }
  }

  if (!SAFE_METHODS.has(input.method.toUpperCase()) && input.origin !== null) {
    if (!originMatchesHost(input.origin, host)) {
      return { allowed: false, reason: 'Origin does not match Host' }
    }
  }

  return { allowed: true }
}
