import type { NextConfig } from "next";

// The browser only talks to localhost:3000. Next.js passes /api/... on to FastAPI, so the
// login cookie belongs to localhost:3000 and no cross-site cookie setup is needed.
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
