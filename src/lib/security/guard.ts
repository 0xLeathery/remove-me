/**
 * The Host and Origin guard and the security headers, as one piece that
 * both entry points use: `src/proxy.ts`, which runs before every page,
 * action and file, and the one route that is outside the proxy
 * (`POST /setup/restore`, see `src/app/setup/restore/route.ts`), which has
 * to do for itself everything the proxy does for the others.
 *
 * The rules are in `request-guard.ts` (who may ask) and `headers.ts` (what
 * every answer carries). Nothing here touches the vault or the database.
 */
import { contentSecurityPolicy, newNonce, securityHeaders } from './headers'
import { checkRequest, readAllowedHosts, type AllowedHost, type GuardResult, type Scheme } from './request-guard'

let cachedList: { value: string | undefined; hosts: AllowedHost[] } | undefined

/** `REMOVE_ME_ALLOWED_HOSTS`, parsed once (unusable entries are reported at startup, see `src/instrumentation.ts`). */
function allowedHosts(): AllowedHost[] {
  const value = process.env.REMOVE_ME_ALLOWED_HOSTS
  if (!cachedList || cachedList.value !== value) {
    cachedList = { value, hosts: readAllowedHosts(value).hosts }
  }
  return cachedList.hosts
}

/**
 * The scheme the browser used. A reverse proxy that terminates TLS must say
 * so with `X-Forwarded-Proto`, or posts from its https pages are refused.
 *
 * @param protocol the protocol of the request's own URL (`http:` or `https:`), used when no proxy says otherwise
 */
function schemeOf(headers: Headers, protocol: string): Scheme {
  const forwarded = headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  if (forwarded === 'https' || forwarded === 'http') return forwarded
  return protocol === 'https:' ? 'https' : 'http'
}

/**
 * Whether a request may proceed: its Host must be this app's, and anything
 * other than a GET or HEAD must come from this app's own origin
 * (`checkRequest`). Reads only the request's headers, never its body.
 */
export function guardRequest(request: { method: string; headers: Headers }, protocol: string): GuardResult {
  return checkRequest({
    method: request.method,
    host: request.headers.get('host'),
    origin: request.headers.get('origin'),
    fetchSite: request.headers.get('sec-fetch-site'),
    scheme: schemeOf(request.headers, protocol),
    allowedHosts: allowedHosts(),
  })
}

/** The security headers for one response, with the policy they carry (it holds that response's nonce). */
export function newSecurityHeaders(): { policy: string; headers: Record<string, string> } {
  const policy = contentSecurityPolicy(newNonce(), {
    development: process.env.NODE_ENV === 'development',
  })
  return { policy, headers: securityHeaders(policy) }
}

/** What a refused request is answered with. Says nothing about why. */
export function forbidden(headers: Record<string, string>): { body: string; init: ResponseInit } {
  return {
    body: 'Forbidden',
    init: {
      status: 403,
      headers: {
        ...headers,
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
      },
    },
  }
}
