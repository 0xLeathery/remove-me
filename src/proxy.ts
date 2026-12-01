import { NextResponse, type NextRequest } from 'next/server'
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
 * Runs before every request, including static files. Stateless: it only
 * checks the Host, Origin and Sec-Fetch-Site headers (see
 * `request-guard.ts`) and never touches the vault or the database.
 */
export function proxy(request: NextRequest) {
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
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  if (result.restoredOrigin) {
    // The browser hid the Origin of a form it posted from one of our own
    // pages (see `checkRequest`). Next.js refuses a server action whose
    // Origin is `null`, so pass on the origin the guard has established.
    const headers = new Headers(request.headers)
    headers.set('origin', result.restoredOrigin)
    return NextResponse.next({ request: { headers } })
  }

  return NextResponse.next()
}
