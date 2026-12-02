import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server in .next/standalone: what the Docker image and
  // `npm start` run (see scripts/start.mjs). `npm run build` replaces the
  // `server.js` Next.js generates there with the project's own, which runs
  // Next.js behind a guard (scripts/prepare-standalone.mjs).
  output: "standalone",
  // The broker registry is read from disk at run time, so the build must
  // carry the files along (see src/lib/registry/load.ts).
  outputFileTracingIncludes: {
    "/*": ["./registry/**/*"],
  },
  // The tracer also sweeps up files whose path looks like a registry folder
  // (for example src/lib/registry, and the made-up broker the tests use in
  // test-fixtures/registry). The server never reads them, and a test broker
  // has no place in a build.
  outputFileTracingExcludes: {
    "/*": ["./src/**/*", "./test-fixtures/**/*"],
  },
  // Do not announce the framework in an `X-Powered-By` header. The other
  // security headers are set per response in src/proxy.ts.
  poweredByHeader: false,
  // Stops `next dev` writing an AGENTS.md into the repository root.
  agentRules: false,
  // Stops `next dev` and `next build` asking registry.npmjs.org for newer
  // Next.js versions (the upgrade reminder). The documented commands should
  // make no network calls; advisories are watched through `npm audit`.
  //
  // `proxyClientMaxBodySize` is deliberately left at its default. For every
  // request that passes src/proxy.ts, Next.js copies the body into memory,
  // up to that size (10 MB), so that the proxy and the route can both read
  // it. M3 raised it to 51 MB for "Restore from a backup file", which made
  // every refused POST cost that much. The restore upload is now outside
  // the proxy (see `config.matcher` in src/proxy.ts) and is read as a
  // stream, so nothing needs more than the default. Measured for M3c: a
  // lower limit changes little, because the server still reads a refused
  // body off the socket to throw it away (.planning/STATE.md). Since M4 the
  // production server refuses such a request before Next.js sees it, and
  // lets no body over 1 MB through to any address but the restore one
  // (src/lib/security/front.ts), so this copy is never more than that.
  experimental: {
    agentUpgrade: false,
  },
  // `next dev` prints every server action call with its arguments. Form data
  // is not shown today, but a plain argument would be: keep it all out of
  // the terminal.
  logging: {
    serverFunctions: false,
  },
};

export default nextConfig;
