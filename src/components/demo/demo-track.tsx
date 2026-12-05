"use client";

import Link from "next/link";
import { ArrowLeft, LayoutDashboard, Store } from "lucide-react";
import { MissingOrder, OrderTrackView } from "@/components/track/order-view";
import { useDemoTrackedOrder } from "@/components/demo/use-demo-orders";

/**
 * The demo tracking page. Same component as the live /track page, fed from the
 * sample data (plus any status the visitor changed on the demo dashboard).
 */
export function DemoTrack({ publicId }: { publicId: string }) {
  const order = useDemoTrackedOrder(publicId);

  if (!order) {
    return <MissingOrder message="الطلب التجريبي ده مش موجود. ارجع للمتجر التجريبي واختار طلب تاني." />;
  }

  return (
    <>
      <div className="mx-auto w-full max-w-xl px-4 pt-4">
        <div className="flex items-center justify-between text-[12px] font-semibold text-ink-mute">
          <Link href="/demo" className="inline-flex items-center gap-1 hover:text-ink">
            <Store className="h-3.5 w-3.5" />
            المتجر التجريبي
          </Link>
          <Link href="/demo/dashboard" className="inline-flex items-center gap-1 hover:text-ink">
            <LayoutDashboard className="h-3.5 w-3.5" />
            لوحة الطلبات
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
      <OrderTrackView
        order={order}
        footerNote="دي نسخة تجريبية — الطلب ده وهمي. الصفحة دي هي نفس الشكل اللي عميلك بيشوفه لما تبعته رابط التتبع."
      />
    </>
  );
}
