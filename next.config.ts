import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The broker registry is read from disk at run time, so the build must
  // carry the files along (see src/lib/registry/load.ts).
  outputFileTracingIncludes: {
    "/*": ["./registry/**/*"],
  },
};

export default nextConfig;
