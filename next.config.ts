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
  // The tracer also sweeps up source files whose path looks like a registry
  // folder (for example src/lib/registry). The server never reads them.
  outputFileTracingExcludes: {
    "/*": ["./src/**/*"],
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
  },
  // `next dev` prints every server action call with its arguments. Form data
  // is not shown today, but a plain argument would be: keep it all out of
  // the terminal.
  logging: {
    serverFunctions: false,
  },
};

export default nextConfig;
