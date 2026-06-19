import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // node-ical is a Node-only CommonJS package (pulls in rrule/moment-timezone).
  // Keep it as a runtime require in the Node server runtime instead of letting
  // the bundler inline it, which breaks the build (BigInt mangling).
  serverExternalPackages: ["node-ical"],
  experimental: {
    // Property photo uploads flow through a Server Action as FormData; the default
    // 1MB cap is too small for camera photos.
    serverActions: { bodySizeLimit: "12mb" },
  },
};

export default nextConfig;
