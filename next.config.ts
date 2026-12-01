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
  // folder (for example src/lib/brokers). The server never reads them.
  outputFileTracingExcludes: {
    "/*": ["./src/**/*"],
  },
  // Stops `next dev` writing an AGENTS.md into the repository root.
  agentRules: false,
};

export default nextConfig;
