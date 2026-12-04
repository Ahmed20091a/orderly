import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/site/navbar";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { Marketplace } from "@/components/site/marketplace";
import { loadMarketplace } from "@/lib/marketplace-data";

/**
 * Server-rendered per request; the first-screen data is cached 60 s inside loadMarketplace. The route
 * stays dynamic because RootLayout reads cookies, so a page-level revalidate here would do nothing.
 * The list streams inside Suspense, so the header and title never wait for the database, and a failed
 * read arrives as null so the client runs its own fetch and can show the real error.
 */
async function MarketplaceFirstScreen() {
  const { stores, products } = await loadMarketplace();
  return <Marketplace initialStores={stores} initialProducts={products} />;
}

function MarketplaceSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="surface h-20 animate-pulse" />
      ))}
    </div>
  );
}

export default function StoresPage() {
  return (
    <div className="min-h-screen bg-sand-50">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <header className="flex items-center justify-between">
          <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Link href="/account/orders" className="text-[12.5px] font-semibold text-ink-soft hover:text-ink">
              حسابي
            </Link>
          </div>
        </header>
        <h1 className="mt-8 text-2xl font-extrabold text-ink">المتاجر والمنتجات</h1>
        <p className="mt-1 text-[13px] text-ink-mute">اختار متجر، حدد منتجاتك وابعت الطلب. المتجر بيراجعه ويرد عليك.</p>

        <div className="mt-6">
          <Suspense fallback={<MarketplaceSkeleton />}>
            <MarketplaceFirstScreen />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
