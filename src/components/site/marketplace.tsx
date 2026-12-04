"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Search, ShoppingBag, Store } from "lucide-react";
import { listOpenProductsAction, listOpenStoresAction, type OpenProduct, type OpenStore } from "@/app/actions/store";
import { formatMoney } from "@/lib/utils";
import { createLatestWins } from "@/lib/latest-wins";
import { isMarketplaceEmpty } from "@/lib/marketplace-state";
import { withTimeout } from "@/lib/with-timeout";

/** Open stores and their products. `compact` is the homepage strip; the full view adds search.
 * `initialStores` / `initialProducts` are the server-rendered first screen: when the page already has
 * the data, the client skips its opening round trip and only re-reads on search. */
export function Marketplace({
  compact = false,
  initialStores = null,
  initialProducts = null,
}: {
  compact?: boolean;
  initialStores?: OpenStore[] | null;
  initialProducts?: OpenProduct[] | null;
}) {
  const [stores, setStores] = useState<OpenStore[] | null>(initialStores);
  const [products, setProducts] = useState<OpenProduct[] | null>(initialProducts);
  /** The server props are read once: a re-render with new array identities must not re-run the opening fetch. */
  const initialStoresRef = useRef(initialStores);
  const initialProductsRef = useRef(initialProducts);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Products requests (initial load and searches): only the newest may write state; unmount cancels all. */
  const productsGate = useRef(createLatestWins());

  useEffect(() => {
    let active = true;
    if (initialStoresRef.current === null) {
      withTimeout(listOpenStoresAction())
        .then((r) => {
          if (!active) return;
          if (r.ok) setStores(r.data);
          else {
            setError(r.error);
            setStores([]);
          }
        })
        .catch(() => {
          if (!active) return;
          setError("تعذر تحميل المتاجر");
          setStores([]);
        });
    }
    let initialIsCurrent = () => true;
    if (initialProductsRef.current === null) {
      initialIsCurrent = productsGate.current.begin();
      withTimeout(listOpenProductsAction())
        .then((r) => {
          if (!active || !initialIsCurrent()) return;
          if (r.ok) setProducts(r.data);
          else {
            setError(r.error);
            setProducts([]);
          }
        })
        .catch(() => {
          if (!active || !initialIsCurrent()) return;
          setError("تعذر تحميل المنتجات");
          setProducts([]);
        });
    }
    return () => {
      active = false;
      productsGate.current.cancel();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function onSearch(value: string) {
    setQuery(value);
    if (timer.current) clearTimeout(timer.current);
    const isCurrent = productsGate.current.begin();
    timer.current = setTimeout(() => {
      withTimeout(listOpenProductsAction(value))
        .then((r) => {
          if (!isCurrent()) return;
          if (r.ok) setProducts(r.data);
          else {
            setError(r.error);
            setProducts([]);
          }
        })
        .catch(() => {
          if (!isCurrent()) return;
          setError("تعذر تحميل المنتجات");
          setProducts([]);
        });
    }, 350);
  }

  const shownStores = compact ? (stores ?? []).slice(0, 8) : (stores ?? []);
  const shownProducts = compact ? (products ?? []).slice(0, 8) : (products ?? []);
  const loading = stores === null || products === null;
  const filtering = query.trim().length > 0;
  const nothing = isMarketplaceEmpty({ storesCount: stores?.length ?? null, productsCount: products?.length ?? null, filtering, error });

  return (
    <div>
      {error ? <p className="mb-3 text-[13px] text-rose-600">{error}</p> : null}

      {!compact ? (
        <div className="relative mb-6">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
          <input
            value={query}
            onChange={(e) => onSearch(e.target.value)}
            maxLength={60}
            placeholder="دوّر على منتج أو متجر"
            aria-label="بحث في المنتجات والمتاجر"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pr-10 pl-3 text-[14px] text-ink outline-none focus:border-brand-500"
          />
        </div>
      ) : null}

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="surface h-20 animate-pulse" />
          ))}
        </div>
      ) : nothing ? (
        <div className="surface p-8 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-ink-mute">
            <Store className="h-6 w-6" />
          </span>
          <p className="mt-3 text-[15px] font-bold text-ink">لسه مفيش متاجر مفتوحة</p>
          <p className="mt-1 text-[13px] text-ink-mute">أول ما تاجر يفتح متجره ويضيف منتجات هيظهر هنا.</p>
        </div>
      ) : (
        <>
          {!filtering && shownStores.length > 0 ? (
            <section>
              <h3 className="mb-3 text-[13px] font-bold text-ink-mute">المتاجر</h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {shownStores.map((s) => (
                  <li key={s.slug}>
                    <Link href={`/s/${s.slug}`} className="surface flex items-center justify-between gap-3 p-4 hover:border-brand-300">
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                          <Store className="h-5 w-5" />
                        </span>
                        <span className="truncate text-[14px] font-extrabold text-ink">{s.storeName}</span>
                      </span>
                      <ArrowLeft className="h-4 w-4 shrink-0 text-ink-mute" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {shownProducts.length > 0 ? (
            <section className={!filtering && shownStores.length > 0 ? "mt-8" : ""}>
              <h3 className="mb-3 text-[13px] font-bold text-ink-mute">{filtering ? "نتائج البحث" : "منتجات"}</h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {shownProducts.map((p, i) => (
                  <li key={`${p.storeSlug}-${p.name}-${i}`}>
                    <Link href={`/s/${p.storeSlug}`} className="surface flex h-full flex-col justify-between gap-3 p-4 hover:border-brand-300">
                      <span className="flex items-start gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-ink-mute">
                          <ShoppingBag className="h-4 w-4" />
                        </span>
                        <span className="text-[14px] font-bold leading-6 text-ink">{p.name}</span>
                      </span>
                      <span className="flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="truncate text-ink-mute">{p.storeName}</span>
                        <span className="shrink-0 font-extrabold text-ink">{formatMoney(p.price, p.currency)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : filtering ? (
            <p className="surface p-6 text-center text-[13px] text-ink-mute">مفيش نتائج للبحث ده.</p>
          ) : null}
        </>
      )}

      {compact && !loading && !nothing ? (
        <div className="mt-5 text-center">
          <Link href="/stores" className="text-[13px] font-bold text-brand-700 hover:underline">
            شوف كل المتاجر والمنتجات
          </Link>
        </div>
      ) : null}
    </div>
  );
}
