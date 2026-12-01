import { NextResponse, type NextRequest } from 'next/server'
import { contentSecurityPolicy, newNonce, securityHeaders } from '@/lib/security/headers'
import { checkRequest, readAllowedHosts, type AllowedHost, type Scheme } from '@/lib/security/request-guard'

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
 */
function schemeOf(request: NextRequest): Scheme {
  const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  if (forwarded === 'https' || forwarded === 'http') return forwarded
  return request.nextUrl.protocol === 'https:' ? 'https' : 'http'
}

/**
 * Runs before every request, including static files. Stateless: it checks
 * the Host, Origin and Sec-Fetch-Site headers (see `request-guard.ts`), sets
 * the security headers on whatever is answered (see `headers.ts`), and never
 * touches the vault or the database.
 */
export function proxy(request: NextRequest) {
  const policy = contentSecurityPolicy(newNonce(), {
    development: process.env.NODE_ENV === 'development',
  })
  const responseHeaders = securityHeaders(policy)

  const result = checkRequest({
    method: request.method,
    host: request.headers.get('host'),
    origin: request.headers.get('origin'),
    fetchSite: request.headers.get('sec-fetch-site'),
    scheme: schemeOf(request),
    allowedHosts: allowedHosts(),
  })

  if (!result.allowed) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: {
        ...responseHeaders,
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
      },
    })
  }

  // The renderer takes the nonce for its script tags from the request's
  // copy of the policy.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('content-security-policy', policy)
  if (result.restoredOrigin) {
    // The browser hid the Origin of a form it posted from one of our own
    // pages (see `checkRequest`). Next.js refuses a server action whose
    // Origin is `null`, so pass on the origin the guard has established.
    requestHeaders.set('origin', result.restoredOrigin)
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  for (const [name, value] of Object.entries(responseHeaders)) response.headers.set(name, value)
  return response
}
