import { unstable_cache } from "next/cache";
import { serviceRpc } from "@/lib/supabase/server";

export type OpenStore = { slug: string; storeName: string };
export type OpenProduct = { name: string; price: number; currency: string; storeSlug: string; storeName: string };

/** Stores that chose to be public. Only the name and the link slug leave the database. */
export function mapOpenStores(data: unknown): OpenStore[] | null {
  if (!Array.isArray(data)) return null;
  return (data as Record<string, unknown>[])
    .filter((s) => typeof s.slug === "string" && typeof s.storeName === "string")
    .map((s) => ({ slug: s.slug as string, storeName: s.storeName as string }));
}

/** Products of open stores. Only name, price, currency and the store's name and link leave the database. */
export function mapOpenProducts(data: unknown): OpenProduct[] | null {
  if (!Array.isArray(data)) return null;
  return (data as Record<string, unknown>[])
    .filter((r) => typeof r.name === "string" && typeof r.storeSlug === "string" && typeof r.storeName === "string" && Number.isFinite(Number(r.price)))
    .map((r) => ({
      name: r.name as string,
      price: Number(r.price),
      currency: typeof r.currency === "string" ? r.currency : "EGP",
      storeSlug: r.storeSlug as string,
      storeName: r.storeName as string,
    }));
}

/**
 * First screen of the marketplace for server rendering: the same two public RPCs the client actions
 * call, read once and shared across requests for 60 s, so /stores arrives with its content instead of
 * a skeleton. A failed read returns empty lists and the client keeps its own retry path.
 */
export const loadMarketplace = unstable_cache(
  async (): Promise<{ stores: OpenStore[]; products: OpenProduct[] }> => {
    const [storesRes, productsRes] = await Promise.all([
      serviceRpc("list_open_stores", { p_limit: 60 }),
      serviceRpc("list_open_products", { p_q: null, p_limit: 48 }),
    ]);
    return {
      stores: mapOpenStores(storesRes.data) ?? [],
      products: mapOpenProducts(productsRes.data) ?? [],
    };
  },
  ["marketplace-first-screen"],
  { revalidate: 60 },
);
