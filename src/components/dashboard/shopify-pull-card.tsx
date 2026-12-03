"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SyncSummary } from "@/lib/platforms/pull-sync";
import { Input, Label } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { connectShopifyPullAction, listPullAction, syncNowAction, type PullState } from "@/app/actions/platform-pull";

const STATUS: Record<Exclude<SyncSummary["status"], "missing">, string> = {
  ok: "آخر تحديث تمام",
  auth: "المتجر رفض المفتاح، اربطه من جديد",
  pii: "المتجر مش بيسمح ببيانات العملاء، فعّل read_customers أو رقّي باقة المتجر",
  error: "آخر تحديث فشل، هيتعاد تلقائي",
  throttled: "شوبيفاي طلب نستنى شوية (ضغط على المتجر)، هيتعاد تلقائي",
  unavailable: "المتجر مش متاح عند شوبيفاي دلوقتي (موقوف أو مقفول أو الخدمة واقفة)، هيتعاد تلقائي",
  network: "مفيش رد من شوبيفاي في الوقت المناسب، هيتعاد تلقائي",
  bad_response: "شوبيفاي رجّع رد مش مفهوم، هيتعاد تلقائي",
  limit: "وصلت للحد اليومي للطلبات",
  plan: "وصلت لحد طلبات باقتك الشهر ده. الباقي هيتسحب تلقائي لما الحد يتجدد أو ترقّي",
};

export function ShopifyPullCard({ onChanged }: { onChanged?: () => void }) {
  const toast = useToast();
  const [state, setState] = useState<PullState | null>(null);
  const [host, setHost] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    const r = await listPullAction();
    if (r.ok) setState(r.data.find((x) => x.platform === "shopify") ?? null);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function connect() {
    setBusy("connect");
    const r = await connectShopifyPullAction({ host, token });
    setBusy("");
    if (!r.ok) return toast.push(r.error, "error");
    setToken("");
    toast.push("تم الربط. الطلبات الجديدة هتتسحب تلقائي كل يوم، وتقدر تحدّث دلوقتي.", "success");
    await load();
    onChanged?.();
  }
  async function sync() {
    setBusy("sync");
    const r = await syncNowAction();
    setBusy("");
    if (!r.ok) return toast.push(r.error, "error");
    const base = r.data.created > 0 ? `وصل ${r.data.created} طلب جديد` : "مفيش طلبات جديدة";
    toast.push(r.data.skipped > 0 ? `${base}، و${r.data.skipped} طلب مااتسحبش لأن بياناته ناقصة (رقم تليفون أو بنود)` : base, r.data.skipped > 0 ? "error" : "success");
    await load();
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>Shopify بمفتاح الـ API</CardTitle>
          {state ? <Badge tone="bg-brand-50 text-brand-700 ring-brand-200">متصل</Badge> : <Badge>غير متصل</Badge>}
        </div>
        <CardDescription>
          بدل ما تضبط Webhook، حط عنوان متجرك ومفتاح وصول بصلاحية قراءة الطلبات والعملاء فقط. أورديرلي بيسحب الطلبات الجديدة كل يوم وكمان لما تدوس تحديث. المفتاح بيتخزن مشفّر على السيرفر ومبيظهرش تاني.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {state ? (
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-soft">
            <span dir="ltr">{state.host}</span>
            <span>{state.lastStatus ? STATUS[state.lastStatus as keyof typeof STATUS] ?? STATUS.error : "لسه ما اتحدّثش"}</span>
            {state.lastSyncAt ? <span>{new Date(state.lastSyncAt).toLocaleString("ar-EG")}</span> : null}
            <Button type="button" variant="outline" onClick={sync} disabled={busy !== ""}>
              <RefreshCw className="h-4 w-4" />
              تحديث دلوقتي
            </Button>
          </div>
        ) : null}
        <p role="note" className="rounded-xl border border-amber-300/60 bg-amber-50 px-3 py-2 text-[12.5px] leading-6 text-ink-soft">
          تجريبي: الربط لسه ما اتجرّبش على متجر حقيقي. اتجرّب على متجر تجريبي، ومفيش ضمان إنه يشتغل مع كل المتاجر. لو ما اشتغلش سجّل طلباتك يدويًا. استيراد بيانات المشتري (الاسم والتليفون والعنوان) محتاج صلاحية read_customers وباقة متجر بتسمح بالوصول لبيانات العملاء. أي طلب بياناته ناقصة بيتعدّ ومابيتسحبش، ومفيش حاجة بتتسحب نص نص. الطلبات المسحوبة بتتسجل بحالة «جديد» ودفع «غير مدفوع» كبداية بس: أورديرلي مش بيتحقق من الدفع مع Shopify، فراجع حالة الدفع وسجّلها بنفسك.
        </p>
        <ol className="list-decimal space-y-1 pr-5 text-[13px] leading-6 text-ink-soft">
          <li>من Dev Dashboard في Shopify (dev.shopify.com) أنشئ تطبيق جديد وربّطه بمتجرك.</li>
          <li>ضيف صلاحيات Admin API: read_orders و read_customers (التانية عشان اسم المشتري ورقمه وعنوانه، بدونها الطلبات مش هتتسحب)، وثبّت التطبيق على المتجر.</li>
          <li>انسخ Admin API access token وحطه هنا مع عنوان متجرك (name.myshopify.com).</li>
        </ol>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="pull-host">عنوان المتجر</Label>
            <Input id="pull-host" name="shop-domain" type="text" inputMode="url" dir="ltr" placeholder="name.myshopify.com" autoComplete="off" data-lpignore="true" data-1p-ignore="true" value={host} onChange={(e) => setHost(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="pull-token">Admin API access token</Label>
            <Input id="pull-token" name="shop-access-token" type="password" dir="ltr" autoComplete="new-password" spellCheck={false} data-lpignore="true" data-1p-ignore="true" value={token} onChange={(e) => setToken(e.target.value)} />
          </div>
        </div>
        <Button type="button" onClick={connect} disabled={busy !== "" || host.trim().length < 2 || token.trim().length < 10}>
          {state ? "تحديث بيانات الربط" : "ربط المتجر"}
        </Button>
      </CardContent>
    </Card>
  );
}
