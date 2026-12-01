import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server in .next/standalone: what the Docker image and
  // `npm start` run (see scripts/start.mjs).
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
  experimental: {
    agentUpgrade: false,
    // Next.js keeps a copy of every request body that passes src/proxy.ts
    // and cuts it off at this size (10 MB unless set here). "Restore from a
    // backup file" takes up to 50 MB (RESTORE_MAX_BYTES in
    // src/lib/db/restore.ts). One megabyte more than that is let through,
    // so that a file over the limit still arrives over the limit and is
    // refused for its size, not cut to fit and then read as damaged.
    proxyClientMaxBodySize: 51 * 1024 * 1024,
  },
  // `next dev` prints every server action call with its arguments. Form data
  // is not shown today, but a plain argument would be: keep it all out of
  // the terminal.
  logging: {
    serverFunctions: false,
  },
};

export default nextConfig;
