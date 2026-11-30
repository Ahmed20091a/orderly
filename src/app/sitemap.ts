import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://orderly.app";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: [string, number][] = [
    ["/", 1],
    ["/register", 0.8],
    ["/stores", 0.6],
    ["/login", 0.4],
    ["/contact", 0.5],
    ["/terms", 0.3],
    ["/privacy", 0.3],
  ];
  return pages.map(([path, priority]) => ({ url: `${SITE}${path}`, changeFrequency: "monthly", priority }));
}
