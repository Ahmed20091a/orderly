import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // /problems-new serves content/problems-board.html from disk; ship it with the function.
  outputFileTracingIncludes: { "/problems-new": ["./content/problems-board.html"] },
  async rewrites() {
    return [{ source: "/.well-known/security.txt", destination: "/security-txt" }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // isolates the browsing context group but still lets sign-in popups work
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          // no cross-domain policy files (legacy Flash/Acrobat vector)
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
        ],
      },
      // The 3D robot model is a static asset with a stable name. A week of cache
      // (plus background revalidation) stops every visit re-downloading 1.4 MB.
      {
        source: "/models/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }],
      },
      // API responses are for this site only (public pages, images and the email logo stay embeddable)
      { source: "/api/:path*", headers: [{ key: "Cross-Origin-Resource-Policy", value: "same-origin" }] },
      // Explicit demo builds are previews: keep them out of search engines.
      ...(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_DEMO_MODE !== "true" && process.env.NEXT_PUBLIC_MIRROR_BANNER !== "1"
        ? []
        : [{ source: "/(.*)", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }]),
      { source: "/admin/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default nextConfig;
