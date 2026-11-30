"use client";

import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useApi } from "@/lib/api";
import { buildProfitReport, type ProfitReport } from "@/lib/reports";
import { cn, formatMoney } from "@/lib/utils";

export default function ProfitPage() {
  const api = useApi();
  const [report, setReport] = useState<ProfitReport | null>(null);
  const [currency, setCurrency] = useState("EGP");

  useEffect(() => {
    Promise.all([api.listOrders(), api.listProducts(), api.getSeller()]).then(([o, p, s]) => {
      if (s.ok) setCurrency(s.data.currency);
      setReport(buildProfitReport(o.ok ? o.data : [], p.ok ? p.data : []));
    });
  }, [api]);

  if (!report) return <PageSkeleton />;
  const stat = (label: string, value: string, tone?: "good" | "bad") => (
    <div className="surface p-4">
      <p className="text-[12px] text-ink-mute">{label}</p>
      <p className={cn("mt-1 text-xl font-extrabold tabular-nums", tone === "bad" ? "text-rose-600" : tone === "good" ? "text-brand-700" : "text-ink")}>{value}</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">الأرباح والتقارير</h1>
        <p className="mt-1 text-[13px] text-ink-mute">صافي الربح من الطلبات اللي اتسلمت بعد التكلفة وشحن المرتجعات. التكلفة بتتاخد من خانة التكلفة في المنتجات.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stat("إيراد المسلَّم", formatMoney(report.revenue, currency))}
        {stat("تكلفة البضاعة", formatMoney(report.cost, currency))}
        {stat("شحن المرتجعات", formatMoney(report.returnedShipping, currency), report.returnedShipping > 0 ? "bad" : undefined)}
        {stat("صافي الربح", formatMoney(report.net, currency), report.net >= 0 ? "good" : "bad")}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {stat("طلبات اتسلمت", String(report.delivered))}
        {stat("مرتجع", String(report.returned))}
        {stat("نسبة المرتجع", `${report.returnRate}%`, report.returnRate >= 20 ? "bad" : undefined)}
      </div>
      {report.missingCost > 0 ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
          في {report.missingCost} صنف مفيش ليه تكلفة، فالربح أعلى من الحقيقي. ضيف التكلفة من صفحة المنتجات.
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>المرتجعات حسب المحافظة</CardTitle>
            <CardDescription>تساعدك تعرف فين بترجع طلباتك أكتر.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {report.byGovernorate.length === 0 ? (
            <p className="text-[13px] text-ink-mute">مفيش طلبات كفاية لسه.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-[13px]">
              {report.byGovernorate.map((g) => (
                <li key={g.governorate} className="flex items-center justify-between py-2.5">
                  <span className="font-semibold text-ink">{g.governorate}</span>
                  <span className="tabular-nums text-ink-soft">
                    {g.returned} من {g.orders} ({g.rate}%)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
