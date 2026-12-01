"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, Inbox, MailOpen, Mail, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { adminListFeedbackAction, adminSetFeedbackStateAction, type FeedbackRow } from "@/app/actions/feedback";
import { cn, formatDateTime } from "@/lib/utils";

const KIND_LABEL: Record<FeedbackRow["kind"], string> = { visitor: "زائر", customer: "عميل" };
type Tab = "all" | "new" | "read" | "archived";
const TAB_LABEL: Record<Tab, string> = { all: "الكل", new: "جديد", read: "مقروء", archived: "مؤرشف" };

function Stars({ value }: { value: number | null }) {
  if (!value) return <span className="text-[11px] font-bold text-slate-400">بدون تقييم</span>;
  return (
    <span className="flex gap-0.5" dir="ltr" aria-label={`التقييم ${value} من 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("h-4 w-4", n <= value ? "fill-amber-400 text-amber-600" : "fill-white text-slate-300")} />
      ))}
    </span>
  );
}

export default function AdminFeedbackPage() {
  const toast = useToast();
  const [items, setItems] = useState<FeedbackRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const r = await adminListFeedbackAction();
    if (r.ok) setItems(r.data.items);
    else setError(r.error);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setState(id: string, action: "read" | "unread" | "archive" | "unarchive") {
    setBusy(id + action);
    const r = await adminSetFeedbackStateAction(id, action);
    setBusy("");
    if (!r.ok) return toast.push(r.error, "error");
    toast.push("تم الحفظ", "success");
    void load();
  }

  const counts = useMemo(() => {
    const live = items.filter((f) => !f.archived_at);
    return {
      all: live.length,
      new: live.filter((f) => !f.read_at).length,
      read: live.filter((f) => f.read_at).length,
      archived: items.filter((f) => f.archived_at).length,
      unrated: live.filter((f) => !f.rating).length,
      avg: (() => {
        const rated = live.filter((f) => f.rating);
        return rated.length ? (rated.reduce((s, f) => s + (f.rating ?? 0), 0) / rated.length).toFixed(1) : "—";
      })(),
    };
  }, [items]);

  const shown = items.filter((f) => (tab === "archived" ? !!f.archived_at : !f.archived_at && (tab === "all" || (tab === "new" ? !f.read_at : !!f.read_at))));

  if (error) return <p className="surface p-6 text-[13px] text-ink-mute">{error}</p>;
  if (!loaded) return <div className="h-64 animate-pulse rounded-2xl bg-white" />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">الآراء</h1>
        <p className="mt-1 text-[13px] text-ink-mute">ملاحظات الزوار والتجّار من صندوق «قول رأيك» — منفصلة تمامًا عن تذاكر الدعم.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="surface p-4"><p className="text-xl font-extrabold text-ink">{counts.all}</p><p className="text-[12px] text-ink-mute">إجمالي الآراء</p></div>
        <div className="surface p-4"><p className="text-xl font-extrabold text-amber-600">{counts.new}</p><p className="text-[12px] text-ink-mute">جديدة (لم تُقرأ)</p></div>
        <div className="surface p-4"><p className="text-xl font-extrabold text-ink">{counts.avg} ★</p><p className="text-[12px] text-ink-mute">متوسط التقييم</p></div>
        <div className="surface p-4"><p className="text-xl font-extrabold text-ink">{counts.unrated}</p><p className="text-[12px] text-ink-mute">بدون تقييم</p></div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={cn("rounded-full px-4 py-1.5 text-[12.5px] font-bold ring-1 transition", tab === t ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink-soft ring-slate-200 hover:bg-slate-50")}>
            {TAB_LABEL[t]} <span className="opacity-70">{counts[t]}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="surface flex flex-col items-center gap-2 p-10 text-center">
          <Inbox className="h-8 w-8 text-slate-300" aria-hidden />
          <p className="text-[13px] font-bold text-ink-mute">مفيش آراء هنا لسه</p>
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map((f) => (
            <div key={f.id} className={cn("surface p-4", !f.read_at && !f.archived_at && "ring-1 ring-amber-200")}>
              <div className="flex items-center gap-2">
                <Stars value={f.rating} />
                {!f.read_at && !f.archived_at ? <Badge className="bg-amber-50 text-amber-700 ring-amber-200">جديد</Badge> : null}
                <span className="text-[11px] text-ink-mute">{formatDateTime(f.created_at)}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-7 text-ink">{f.body}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Badge className="bg-slate-100 text-slate-600 ring-slate-200">{KIND_LABEL[f.kind]}</Badge>
                {f.name ? <span className="text-[12px] font-bold text-ink-soft">{f.name}</span> : null}
                {f.store_slug ? <span className="text-[12px] text-ink-mute">من متجر: {f.store_slug}</span> : null}
                <span className="flex-1" />
                {!f.read_at && !f.archived_at ? (
                  <Button type="button" size="sm" loading={busy === f.id + "read"} onClick={() => void setState(f.id, "read")}>
                    <MailOpen className="h-3.5 w-3.5" aria-hidden />
                    تحديد كمقروء
                  </Button>
                ) : !f.archived_at ? (
                  <Button type="button" size="sm" variant="outline" loading={busy === f.id + "unread"} onClick={() => void setState(f.id, "unread")}>
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                    إعادة للجديد
                  </Button>
                ) : null}
                {!f.archived_at ? (
                  <Button type="button" size="sm" variant="outline" loading={busy === f.id + "archive"} onClick={() => void setState(f.id, "archive")}>
                    <Archive className="h-3.5 w-3.5" aria-hidden />
                    أرشفة
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="outline" loading={busy === f.id + "unarchive"} onClick={() => void setState(f.id, "unarchive")}>
                    <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
                    إلغاء الأرشفة
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
