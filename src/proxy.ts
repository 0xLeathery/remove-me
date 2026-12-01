import { NextResponse, type NextRequest } from 'next/server'
import { forbidden, guardRequest, newSecurityHeaders } from '@/lib/security/guard'

/**
 * Runs before every request, including static files, with one exception
 * (see `config` below). Stateless: it checks the Host, Origin and
 * Sec-Fetch-Site headers (see `request-guard.ts`), sets the security
 * headers on whatever is answered (see `headers.ts`), and never touches
 * the vault or the database.
 *
 * In production this is the second time the request is checked: the server
 * runs the same guard before Next.js sees the request at all
 * (`src/lib/security/front.ts`), because Next.js reads a request's body
 * before it calls this function. `next dev` has no such front, so there
 * this is the only check. It stays in both: it is what sets the security
 * headers, with the nonce, on everything the app answers.
 */
export function proxy(request: NextRequest) {
  const { policy, headers: responseHeaders } = newSecurityHeaders()
  const result = guardRequest(request, request.nextUrl.protocol)

  if (!result.allowed) {
    const refusal = forbidden(responseHeaders)
    return new NextResponse(refusal.body, refusal.init)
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

/**
 * Every path but one. `/setup/restore` takes the upload of a backup file,
 * up to 50 MB. For a request that passes the proxy, Next.js copies the
 * body into memory (twice) so that the proxy and the route can both read
 * it, and it does so before the proxy has answered: a refused upload would
 * be held in memory all the same. Outside the proxy, the route reads the
 * body as a stream, and reads none of it when it refuses the request.
 *
 * The route therefore has no proxy in front of it and applies the same
 * guard and the same headers itself, with the same functions
 * (`src/app/setup/restore/route.ts`). The exception is that exact path and
 * nothing else: anything under it, or beside it, still passes the proxy.
 * `src/app/setup/__tests__/restore-route.test.ts` holds both to this.
 */
export const config = {
  matcher: ['/((?!setup/restore$).*)'],
}
