/**
 * Host and Origin allow-listing for every request (used by `src/proxy.ts`).
 *
 * The app listens on the loopback interface, but a web page on any site can
 * still make the user's browser send requests to it. Three checks close that:
 *
 * - Host: must be a loopback name (or one the operator listed). This defeats
 *   DNS rebinding, where an attacker's domain is made to resolve to
 *   127.0.0.1 so that their page becomes "same-origin" with the app.
 * - Sec-Fetch-Site: anything other than GET and HEAD that the browser itself
 *   marks as `cross-site` is refused, whatever else it carries.
 * - Origin: for anything other than GET and HEAD, an `Origin` header, when
 *   present, must name the same scheme, host and port as the request. This
 *   rejects cross-site form posts and fetches, and posts from another port
 *   on the same machine.
 *
 * Pure functions, no state, no access to the vault.
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const SAFE_METHODS = new Set(['GET', 'HEAD'])
const HOST_PATTERN = /^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?$/

export type Scheme = 'http' | 'https'

/** One entry of `REMOVE_ME_ALLOWED_HOSTS`. */
export interface AllowedHost {
  /** Lower case. IPv6 addresses keep their brackets. */
  name: string
  /** `null` allows the name on any port. */
  port: string | null
}

export interface GuardInput {
  method: string
  /** The `Host` header, or `null` when absent. */
  host: string | null
  /** The `Origin` header, or `null` when absent. */
  origin: string | null
  /** The `Sec-Fetch-Site` header, or `null` when absent (older browsers, plain http on a network name, other clients). */
  fetchSite?: string | null
  /** The scheme the browser used to reach the app. Defaults to `http`. */
  scheme?: Scheme
  /** Extra hosts the operator allows (see `readAllowedHosts`). */
  allowedHosts: readonly AllowedHost[]
}

export type GuardResult =
  | {
      allowed: true
      /**
       * Set when the browser hid the Origin (`Origin: null`) of a request it
       * marked as same-origin: the origin the request really came from.
       */
      restoredOrigin?: string
    }
  | { allowed: false; reason: string }

function defaultPort(scheme: Scheme): string {
  return scheme === 'https' ? '443' : '80'
}

/** Splits `host[:port]` into name and port. `null` when it is not a plain host[:port]. */
function parseHost(host: string): { name: string; port: string | null } | null {
  const match = HOST_PATTERN.exec(host.trim().toLowerCase())
  if (!match) return null
  if (match[2] !== undefined) {
    const port = Number(match[2])
    if (port < 1 || port > 65535) return null
  }
  return { name: match[1], port: match[2] ?? null }
}

/**
 * Reads `REMOVE_ME_ALLOWED_HOSTS`: a comma-separated list of host names,
 * each optionally with a port (`nas.home.arpa`, `nas.home.arpa:8443`).
 *
 * @returns the usable entries, and the ones that can never match a Host
 *   header (a URL, a path, a wildcard, a bad port) so the caller can warn
 */
export function readAllowedHosts(value: string | undefined): { hosts: AllowedHost[]; unusable: string[] } {
  const hosts: AllowedHost[] = []
  const unusable: string[] = []
  for (const raw of (value ?? '').split(',')) {
    const entry = raw.trim()
    if (entry.length === 0) continue
    const parsed = parseHost(entry)
    if (parsed) hosts.push(parsed)
    else unusable.push(entry)
  }
  return { hosts, unusable }
}

function hostIsAllowed(
  host: { name: string; port: string | null },
  scheme: Scheme,
  allowedHosts: readonly AllowedHost[]
): boolean {
  if (LOOPBACK_HOSTS.has(host.name)) return true
  const port = host.port ?? defaultPort(scheme)
  return allowedHosts.some((entry) => entry.name === host.name && (entry.port === null || entry.port === port))
}

function originMatchesHost(origin: string, host: { name: string; port: string | null }, scheme: Scheme): boolean {
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  if (url.protocol !== `${scheme}:`) return false
  if (url.hostname.toLowerCase() !== host.name) return false
  // `URL` drops a port that is the default for its scheme.
  return (url.port || defaultPort(scheme)) === (host.port ?? defaultPort(scheme))
}

/** Decides whether a request may proceed. */
export function checkRequest(input: GuardInput): GuardResult {
  const scheme = input.scheme ?? 'http'
  const host = input.host === null ? null : parseHost(input.host)
  if (!host) return { allowed: false, reason: 'Host header missing or malformed' }

  if (!hostIsAllowed(host, scheme, input.allowedHosts)) {
    return { allowed: false, reason: 'Host not allowed' }
  }

  if (SAFE_METHODS.has(input.method.toUpperCase())) return { allowed: true }

  const fetchSite = input.fetchSite?.trim().toLowerCase() ?? null
  if (fetchSite === 'cross-site') return { allowed: false, reason: 'Cross-site request' }

  if (input.origin === null) return { allowed: true }

  if (input.origin === 'null') {
    // Our pages are served with `Referrer-Policy: no-referrer`, which makes
    // the browser send `Origin: null` when it posts a form itself (before
    // the page's scripts have loaded). Web content cannot set
    // `Sec-Fetch-Site`, so `same-origin` there is the browser's own word.
    // Without it, a hidden Origin could be a sandboxed frame or a redirect.
    if (fetchSite !== 'same-origin') return { allowed: false, reason: 'Origin hidden' }
    return {
      allowed: true,
      restoredOrigin: `${scheme}://${host.name}${host.port === null ? '' : `:${host.port}`}`,
    }
  }

  if (!originMatchesHost(input.origin, host, scheme)) {
    return { allowed: false, reason: 'Origin does not match Host' }
  }
  return { allowed: true }
}
