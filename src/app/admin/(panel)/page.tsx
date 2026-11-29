"use client";

import { Meter } from "@/components/ui/meter";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, ClipboardList, Store, UserCheck, UserX } from "lucide-react";
import { StatCard } from "@/components/dashboard/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { formatDateTime, formatNumber, ORDER_STATUS_LABEL } from "@/lib/utils";
import type { AdminStats, OrderStatus } from "@/lib/types";

export default function AdminDashboardPage() {
  const api = useApi();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.adminStats().then((result) => {
      if (result.ok) setStats(result.data);
      else setError(result.error);
      setLoading(false);
    });
  }, [api]);

  if (error) {
    return (
      <div className="surface p-8 text-center">
        <p className="text-[14px] font-bold text-rose-600">{error}</p>
      </div>
    );
  }

  const statuses = Object.keys(ORDER_STATUS_LABEL) as OrderStatus[];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ink">نظرة عامة على المنصة</h1>
          <p className="mt-1 text-[13px] text-ink-mute">أرقام إجمالية عن البائعين والطلبات.</p>
        </div>
        <Link href="/admin/sellers">
          <Button variant="outline" size="sm">
            <Store className="h-4 w-4" />
            إدارة البائعين
          </Button>
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="إجمالي البائعين"
          value={loading ? "—" : formatNumber(stats?.sellers.total ?? 0)}
          icon={Store}
        />
        <StatCard
          label="حسابات نشطة"
          value={loading ? "—" : formatNumber(stats?.sellers.active ?? 0)}
          icon={UserCheck}
          tone="bg-brand-50 text-brand-700"
        />
        <StatCard
          label="حسابات موقوفة"
          value={loading ? "—" : formatNumber(stats?.sellers.suspended ?? 0)}
          icon={UserX}
          tone="bg-rose-50 text-rose-700"
        />
        <StatCard
          label="طلبات هذا الشهر"
          value={loading ? "—" : formatNumber(stats?.orders.thisMonth ?? 0)}
          icon={ClipboardList}
          tone="bg-sky-50 text-sky-700"
          hint={`الإجمالي ${formatNumber(stats?.orders.total ?? 0)} طلب`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>توزيع الطلبات على الحالات</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {statuses.map((status) => {
              const count = stats?.orders.byStatus?.[status] ?? 0;
              const total = stats?.orders.total || 1;
              const width = Math.round((count / total) * 100);
              return (
                <div key={status}>
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-ink-soft">{ORDER_STATUS_LABEL[status]}</span>
                    <span className="text-ink-mute">{formatNumber(count)}</span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <Meter percent={width} className="bg-brand-500" />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-ink-mute" />
              آخر عمليات إدارية
            </CardTitle>
            <Link href="/admin/audit" className="text-[12px] font-semibold text-brand-700 hover:underline">
              السجل الكامل
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {(stats?.recentAudit ?? []).length === 0 ? (
              <p className="rounded-xl bg-sand-50 px-3 py-4 text-center text-[12px] text-ink-mute">
                مفيش عمليات مسجلة بعد.
              </p>
            ) : (
              stats?.recentAudit.map((entry) => (
                <div key={entry.id} className="rounded-xl bg-sand-50 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="bg-white text-ink-soft ring-slate-200">{entry.action}</Badge>
                    <span className="text-[10.5px] text-ink-mute">
                      {formatDateTime(entry.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[11.5px] text-ink-mute" dir="ltr">
                    {entry.actorEmail}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
