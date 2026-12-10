import type { NextConfig } from "next";
import "./src/env";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.trycloudflare.com"],
  experimental: {
    agentFeedback: true,
    agentUpgrade: "security",
  },
  cacheComponents: true,
  // Chef reads its skills (SKILL.md) from disk at run time: ship them with the route
  outputFileTracingIncludes: {
    "/api/chef/[chatId]": ["./src/chef/skills/**/*.md"],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
