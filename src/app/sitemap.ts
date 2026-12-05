import type { MetadataRoute } from "next";
import { IS_DEMO } from "@/lib/config";
import { serviceRpc } from "@/lib/supabase/server";

// Rebuilt at most every 5 minutes so a closed store leaves the sitemap without a deploy.
export const revalidate = 300;

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://orderly.app";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: [string, number, MetadataRoute.Sitemap[number]["changeFrequency"]][] = [
    ["/", 1, "weekly"],
    ["/how-it-works", 0.7, "monthly"],
    ["/register", 0.8, "monthly"],
    ["/stores", 0.6, "daily"],
    ["/login", 0.4, "monthly"],
    ["/contact", 0.5, "monthly"],
    ["/terms", 0.3, "yearly"],
    ["/privacy", 0.3, "yearly"],
  ];
  const entries: MetadataRoute.Sitemap = pages.map(([path, priority, changeFrequency]) => ({
    url: `${SITE}${path}`,
    changeFrequency,
    priority,
  }));
  // Every open store's public page is indexable; list_open_stores is service_role-only
  // and already powers the public stores directory, so this adds no new data exposure.
  if (!IS_DEMO) {
    const { data } = await serviceRpc("list_open_stores", { p_limit: 100 });
    const stores = Array.isArray(data) ? (data as { slug?: unknown }[]) : [];
    for (const store of stores) {
      const slug = typeof store.slug === "string" ? store.slug : "";
      if (slug) entries.push({ url: `${SITE}/s/${slug}`, changeFrequency: "weekly", priority: 0.7 });
    }
  }
  return entries;
}
