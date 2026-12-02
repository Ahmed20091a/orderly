"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useApi } from "@/lib/api";
import { formatDateTime, formatNumber } from "@/lib/utils";
import type { AuditEntry } from "@/lib/types";

const ACTION_LABEL: Record<string, string> = {
  "seller.status_changed": "تغيير حالة حساب بائع",
  "admin.signed_in": "دخول الإدارة بكود البريد",
  "seller.suspended": "إيقاف حساب بائع",
  "seller.activated": "تفعيل حساب بائع",
  "settings.updated": "تحديث إعدادات المنصة",
  "order.replacement_created": "إنشاء طلب بديل مجاني",
  "admin.bootstrap": "تهيئة أول حساب إدارة",
  "audit.purged": "تنظيف سجل العمليات",
  "help_ticket.deleted": "حذف محادثة دعم",
  "help.staff_reply": "رد فريق الدعم",
  "help.admin_reply": "رد الإدارة على محادثة دعم",
  "help.admin_note": "ملاحظة داخلية على محادثة دعم",
  "payment.exception_reviewed": "مراجعة دفع محتاج تسوية",
  "help.ticket_status": "تغيير حالة محادثة دعم",
};

export default function AdminAuditPage() {
  const api = useApi();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.adminAuditLog().then((result) => {
      if (result.ok) setEntries(result.data);
      else setError(result.error);
      setLoading(false);
    });
  }, [api]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">سجل العمليات الإدارية</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          العمليات الإدارية الأساسية بتتسجل هنا على قدر الإمكان (مش ضمان إن كل حاجة بتتسجل)، والسجل للقراءة فقط — مفيش تعديل أو حذف من التطبيق.
        </p>
      </div>

      {error ? (
        <div className="surface p-6 text-center text-[13px] font-semibold text-rose-600">{error}</div>
      ) : null}

      <div className="surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <span className="flex items-center gap-2 text-[12.5px] font-bold text-ink">
            <Activity className="h-4 w-4 text-ink-mute" />
            {loading ? "جاري التحميل…" : `${formatNumber(entries.length)} عملية`}
          </span>
          <span className="text-[11px] text-ink-mute">آخر 200 عملية</span>
        </div>
        <ul className="divide-y divide-slate-100">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="bg-brand-50 text-brand-700 ring-brand-200">
                    {ACTION_LABEL[entry.action] ?? entry.action}
                  </Badge>
                  {entry.targetType ? (
                    <span className="text-[11px] text-ink-mute">
                      {entry.targetType}
                      {entry.targetId ? ` · ${entry.targetId.slice(0, 8)}` : ""}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate text-[11.5px] text-ink-mute" dir="ltr">
                  {entry.actorEmail}
                </p>
                {entry.details ? (
                  <p className="mt-1 break-all text-[11px] text-ink-mute" dir="ltr">
                    {JSON.stringify(entry.details)}
                  </p>
                ) : null}
              </div>
              <span className="shrink-0 text-[11px] text-ink-mute">
                {formatDateTime(entry.createdAt)}
              </span>
            </li>
          ))}
          {!loading && entries.length === 0 ? (
            <li className="px-4 py-10 text-center text-[13px] text-ink-mute">
              مفيش عمليات مسجلة بعد.
            </li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}
