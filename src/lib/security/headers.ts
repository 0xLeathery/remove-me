/**
 * Response headers every page, file and refusal carries (set by
 * `src/proxy.ts`).
 *
 * - `Content-Security-Policy`: nothing may frame the app, and a page runs
 *   only the scripts the server itself put there. Each response gets a fresh
 *   nonce; Next.js reads it from the request's copy of the policy and puts
 *   it on its own script tags. `'strict-dynamic'` lets those scripts load
 *   the page's other chunks; an injected `<script>` or inline handler has no
 *   nonce and does not run.
 * - `X-Content-Type-Options: nosniff`: the browser never guesses a type.
 * - `Referrer-Policy: no-referrer`: no address of this app, which can hold a
 *   request's ID, goes to a broker's site when its link is followed.
 *
 * Styles allow inline: the interface libraries (Radix, Sonner) set `style`
 * attributes and add a style element at run time, neither of which can
 * carry a nonce. Styles cannot run code or send data on their own here
 * because images, fonts and connections are held to this origin.
 */

/** A fresh nonce for one response: 128 random bits in base64. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes))
}

/**
 * The policy for one response.
 *
 * @param nonce from `newNonce()`, never reused
 * @param options.development `next dev` only: React's development build needs `eval`
 */
export function contentSecurityPolicy(nonce: string, options: { development: boolean }): string {
  const script = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"]
  if (options.development) script.push("'unsafe-eval'")

  // No `upgrade-insecure-requests`: the app is served over plain http on localhost.
  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The headers to set on every response. */
export function securityHeaders(policy: string): Record<string, string> {
  return {
    'Content-Security-Policy': policy,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  }
}
