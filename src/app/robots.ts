import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://orderly.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/dashboard", "/track", "/account", "/api", "/auth", "/reset-password", "/confirm-email", "/demo", "/problems-new"] }],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
