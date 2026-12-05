"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { MissingOrder, OrderTrackView } from "@/components/track/order-view";
import { useApi } from "@/lib/api";
import type { PublicOrder } from "@/lib/types";

export default function TrackOrderPage() {
  const api = useApi();
  const params = useParams<{ publicId: string }>();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .getPublicOrder(params.publicId)
      .then((result) => {
        if (!alive) return;
        if (result.ok) setOrder(result.data);
        else setError(result.error);
        setLoading(false);
      })
      .catch(() => {
        // A failed or dropped action call must never leave the spinner running forever.
        if (!alive) return;
        setError("تعذر تحميل الطلب، جرب تاني");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, params.publicId]);

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-sand-50 px-4">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }

  if (!order) {
    return (
      <MissingOrder message={error || "الرابط غير صحيح أو الطلب اتشال. تأكد من الرابط اللي وصلك من المتجر."} />
    );
  }

  return <OrderTrackView order={order} />;
}
