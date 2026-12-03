import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { JsonLd } from "@/components/site/json-ld";
import { IS_DEMO } from "@/lib/config";
import { serviceRpc } from "@/lib/supabase/server";
import StoreClient from "./store-client";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://orderly.app";

type Props = { params: Promise<{ slug: string }> };

type StoreFacts = {
  storeName: string;
  ratingAvg: number | null;
  ratingCount: number;
};

/** Public facts for SEO tags: store name plus the review summary, all service-role reads. */
async function loadStoreFacts(slug: string): Promise<StoreFacts | null> {
  if (IS_DEMO || !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) return null;
  const [store, reviews] = await Promise.all([
    serviceRpc("get_public_store", { p_slug: slug }),
    serviceRpc("store_reviews", { p_slug: slug }),
  ]);
  const raw = store.data as Record<string, unknown> | null;
  const storeName = typeof raw?.storeName === "string" ? raw.storeName : "";
  if (!storeName) return null;
  const rows = Array.isArray(reviews.data) ? (reviews.data as { rating?: unknown }[]) : [];
  const rated = rows.map((r) => Number(r.rating)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 5);
  return {
    storeName,
    ratingAvg: rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null,
    ratingCount: rated.length,
  };
}

// Same facts are read by generateMetadata and by the page in one request: cache() reads once per request, unstable_cache shares the read across requests for 60 s
// (store name and rating summary only; the page stays dynamic so the per-request CSP nonce still applies).
const cachedFacts = unstable_cache(loadStoreFacts, ["store-facts"], { revalidate: 60 });
const storeFacts = cache((slug: string) => cachedFacts(slug));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const facts = await storeFacts(slug);
  if (!facts) return { title: "متجر" };
  const description = `اطلب أونلاين من ${facts.storeName}: منتجات وأسعار واضحة، والتوصيل لحد باب البيت.`;
  return {
    title: facts.storeName,
    description,
    alternates: { canonical: `${SITE}/s/${slug}` },
    openGraph: { title: facts.storeName, description, url: `${SITE}/s/${slug}`, type: "website" },
  };
}

export default async function StorePage({ params }: Props) {
  const { slug } = await params;
  const facts = await storeFacts(slug);
  const jsonLd: Record<string, unknown> | null = facts
    ? {
        "@context": "https://schema.org",
        "@type": "Store",
        name: facts.storeName,
        url: `${SITE}/s/${slug}`,
        inLanguage: "ar",
        ...(facts.ratingAvg !== null && facts.ratingCount > 0
          ? { aggregateRating: { "@type": "AggregateRating", ratingValue: facts.ratingAvg, reviewCount: facts.ratingCount } }
          : {}),
      }
    : null;
  return (
    <>
      {jsonLd ? <JsonLd data={jsonLd} /> : null}
      <StoreClient />
    </>
  );
}
