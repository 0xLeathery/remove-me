/**
 * The production server: one Node.js process and one listening socket.
 *
 *   client ──► http server (this file) ──► front (src/lib/security/front.ts) ──► Next.js
 *
 * Next.js is run as a custom server: it is asked for its request handler
 * and never listens on anything itself. The only way to it is through the
 * front, in this process, so there is no second port or socket that another
 * program on the machine could reach. A request the front passes is the
 * very request object Node made: nothing is forwarded, copied or rewritten.
 *
 * `npm start` (scripts/start.mjs) and the Docker image both run
 * `.next/standalone/server.js`, which `npm run build` replaces with
 * `scripts/standalone-server.cjs`; that file checks the Node.js version and
 * then calls `start` here. Next.js's own generated `server.js` is not kept,
 * so the build holds no way to start the framework without the front.
 * `next dev` does not come through here: development has no front, only the
 * guard inside the app (`src/proxy.ts`).
 *
 * Compiled by itself (`scripts/prepare-standalone.mjs`), with the files it
 * imports: only relative imports, Node's own modules and `next`.
 */
import { readFileSync } from 'node:fs'
import { Server, createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import { frontListener, refuseUpgrade } from '../lib/security/front'

/** `0.0.0.0` → `localhost`, an IPv6 address in brackets: a host as it stands in a URL. */
function hostInUrl(hostname: string): string {
  if (hostname === '0.0.0.0') return 'localhost'
  if (hostname === '::' || hostname === '[::]') return '[::1]'
  return hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname
}

/**
 * Starts the server.
 *
 * - `HOSTNAME`: the interface to listen on. Default `127.0.0.1` (Next.js's
 *   own standalone server listens on every interface by default; this one
 *   does so only when told to, as the Docker image tells it).
 * - `PORT`: default 3000.
 * - `KEEP_ALIVE_TIMEOUT`: milliseconds, as Next.js's standalone server takes it.
 *
 * @param dir the standalone build folder (where `server.js` is)
 */
export async function start(dir: string): Promise<void> {
  // Before the framework is loaded: it chooses its production code by this.
  ;(process.env as Record<string, string>).NODE_ENV = 'production'
  process.chdir(dir)

  const port = Number.parseInt(process.env.PORT ?? '', 10) || 3000
  const hostname = process.env.HOSTNAME || '127.0.0.1'

  // The configuration `next build` wrote for its own standalone server.
  const config = readFileSync(join(dir, 'front', 'next-config.json'), 'utf8')
  JSON.parse(config) // throws, and so stops the start, when the file is not what the build wrote
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = config
  // Next.js's own server sets these two when it listens.
  process.env.PORT = String(port)
  // A server action that redirects makes the server ask itself for the next
  // page at this origin (a request that comes in through the front like any
  // other); without it, the origin would be taken from the request's headers.
  process.env.__NEXT_PRIVATE_ORIGIN = `http://${hostInUrl(hostname)}:${port}`

  const { default: next } = await import('next')
  const app = next({
    dev: false,
    dir,
    hostname,
    port,
    // Next.js attaches its WebSocket handler (hot reloading, in
    // development) to the server it is given. It is given one that never
    // listens: nothing reaches the framework except through the front.
    httpServer: new Server(),
  })
  // Runs the startup checks (src/instrumentation.ts), which may refuse to start.
  await app.prepare()
  const handle = app.getRequestHandler()

  const toApp = (request: IncomingMessage, response: ServerResponse): void => {
    handle(request, response).catch((error: unknown) => {
      // No address in the log: an address can hold a request's ID.
      console.error('remove-me: a request could not be handled.')
      console.error(error)
      if (!response.headersSent) response.statusCode = 500
      response.end('Internal Server Error')
    })
  }

  const server = createServer(frontListener(toApp))
  server.on('checkContinue', frontListener(toApp, { expectsContinue: true }))
  server.on('upgrade', (request, socket) => refuseUpgrade(request, socket as Socket))

  const keepAliveTimeout = Number.parseInt(process.env.KEEP_ALIVE_TIMEOUT ?? '', 10)
  if (Number.isFinite(keepAliveTimeout) && keepAliveTimeout >= 0) server.keepAliveTimeout = keepAliveTimeout

  server.on('error', (error) => {
    console.error('remove-me: the server could not start.')
    console.error(error)
    process.exit(1)
  })

  // Stop taking connections, let requests in progress finish, then leave.
  // A container's first process gets no default handling of these signals.
  let stopping = false
  const stop = (code: number) => () => {
    if (stopping) return
    stopping = true
    setTimeout(() => process.exit(code), 5000).unref()
    server.close(() => {
      app.close().then(
        () => process.exit(code),
        () => process.exit(code)
      )
    })
    server.closeIdleConnections()
  }
  process.on('SIGINT', stop(130))
  process.on('SIGTERM', stop(143))

  await new Promise<void>((resolve) => server.listen(port, hostname, resolve))
  console.log(`remove-me: ready on http://${hostInUrl(hostname)}:${port} (listening on ${hostname})`)
}
