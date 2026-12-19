import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Сборка для Docker (слайс 5): .next/standalone с server.js и только нужными node_modules.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
