import { unstable_cache } from "next/cache";
import { serviceRpc } from "@/lib/supabase/server";
import { logServerError } from "@/lib/server-log";
import { withTimeout } from "@/lib/with-timeout";

export type OpenStore = { slug: string; storeName: string };
export type OpenProduct = { name: string; price: number; currency: string; storeSlug: string; storeName: string };

export type MarketplaceFirstScreen = {
  stores: OpenStore[] | null;
  products: OpenProduct[] | null;
};

/** Stores that chose to be public. Only the name and the link slug leave the database. */
export function mapOpenStores(data: unknown): OpenStore[] | null {
  if (!Array.isArray(data)) return null;
  return (data as Record<string, unknown>[])
    .filter((s) => s !== null && typeof s === "object" && typeof s.slug === "string" && typeof s.storeName === "string")
    .map((s) => ({ slug: s.slug as string, storeName: s.storeName as string }));
}

/** Products of open stores. Only name, price, currency and the store's name and link leave the database. */
export function mapOpenProducts(data: unknown): OpenProduct[] | null {
  if (!Array.isArray(data)) return null;
  return (data as Record<string, unknown>[])
    .filter((r) => r !== null && typeof r === "object" && typeof r.name === "string" && typeof r.storeSlug === "string" && typeof r.storeName === "string" && Number.isFinite(Number(r.price)))
    .map((r) => ({
      name: r.name as string,
      price: Number(r.price),
      currency: typeof r.currency === "string" ? r.currency : "EGP",
      storeSlug: r.storeSlug as string,
      storeName: r.storeName as string,
    }));
}

type RpcResult = { data: unknown; error: { message: string } | null };

/** One public read with a bound: a hung or throwing call becomes a null half, never a page error. */
async function readHalf(scope: string, run: () => Promise<RpcResult>): Promise<RpcResult> {
  try {
    const res = await withTimeout(run());
    if (res.error) logServerError(scope, res.error.message);
    return res;
  } catch (e) {
    logServerError(scope, e);
    return { data: null, error: { message: "read_failed" } };
  }
}

/**
 * First screen of the marketplace for server rendering: the same two public RPCs the client actions
 * call, read once and shared across requests of one server instance for 60 s.
 *
 * A failed or slow read returns null for that half, never an empty list: the page passes null to the
 * client, which runs its own rate-limited fetch and shows the real error, so a database failure is
 * never rendered as "there are no stores" and never hidden behind the cache. The 60 s cache is a
 * staleness bound for the data, not a rate limit: it is per instance, not global, and this path does
 * not go through enforceClientLimit, so the RPC rate under load is bounded by Supabase, not here.
 * Failures are logged through logServerError; successful call counts are not logged, because the
 * repository allows no console path outside that helper.
 */
export const loadMarketplace = unstable_cache(
  async (): Promise<MarketplaceFirstScreen> => {
    const [storesRes, productsRes] = await Promise.all([
      readHalf("marketplace-stores", () => serviceRpc("list_open_stores", { p_limit: 60 })),
      readHalf("marketplace-products", () => serviceRpc("list_open_products", { p_q: null, p_limit: 48 })),
    ]);
    return {
      stores: storesRes.error ? null : mapOpenStores(storesRes.data),
      products: productsRes.error ? null : mapOpenProducts(productsRes.data),
    };
  },
  ["marketplace-first-screen"],
  { revalidate: 60, tags: ["marketplace"] },
);
