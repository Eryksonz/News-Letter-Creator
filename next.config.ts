import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg", "libsodium-wrappers"],
  outputFileTracingIncludes: {
    "/api/github/*": ["./engine/scripts/**/*", "./engine/config/**/*"],
  },
};

export default nextConfig;
