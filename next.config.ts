import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone gives a tiny self-contained server for VPS builds
  // (`npm run build && npm start`). Vercel builds its own output, and the
  // Docker image serves via `next start`, so skip standalone bundling there.
  output: process.env.VERCEL || process.env.DOCKER_BUILD ? undefined : "standalone",
  // Dev-only: the dev-tools indicator renders as a bottom-LEFT overlay that
  // sits on top of the mobile bottom tab bar and eats its first tap. It never
  // exists in production builds, but the dev preview must be usable too.
  devIndicators: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
