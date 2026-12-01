import { NextResponse, type NextRequest } from 'next/server'
import { checkRequest, parseAllowedHosts } from '@/lib/security/request-guard'

/**
 * Runs before every request, including static files. Stateless: it only
 * checks the Host and Origin headers (see `request-guard.ts`) and never
 * touches the vault or the database.
 */
export function proxy(request: NextRequest) {
  const result = checkRequest({
    method: request.method,
    host: request.headers.get('host'),
    origin: request.headers.get('origin'),
    allowedHosts: parseAllowedHosts(process.env.REMOVE_ME_ALLOWED_HOSTS),
  })

  if (!result.allowed) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  return NextResponse.next()
}
