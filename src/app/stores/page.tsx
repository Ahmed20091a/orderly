import Link from "next/link";
import { Logo } from "@/components/site/navbar";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { Marketplace } from "@/components/site/marketplace";
import { loadMarketplace } from "@/lib/marketplace-data";

/**
 * Server-rendered and revalidated: the first screen of stores and products is in the HTML, so the page
 * no longer paints a skeleton while two client round trips finish. 60 s of staleness is the trade.
 */
export const revalidate = 60;

export default async function StoresPage() {
  const { stores, products } = await loadMarketplace();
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
          <Marketplace initialStores={stores} initialProducts={products} />
        </div>
      </div>
    </div>
  );
}
