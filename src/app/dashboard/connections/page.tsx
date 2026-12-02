"use client";

import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Link2, Trash2 } from "lucide-react";
import { ShopifyPullCard } from "@/components/dashboard/shopify-pull-card";
import { OnboardingSteps } from "@/components/site/onboarding-steps";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { saveSourceStepAction } from "@/app/actions/sources";
import { connectPlatformAction, listConnectionsAction, removeConnectionAction, type PlatformConnection } from "@/app/actions/platforms";

interface Info {
  id: "shopify" | "woocommerce" | "easyorders";
  label: string;
  tested: boolean;
  secretLabel: string;
  steps: string[];
}

const PLATFORMS: Info[] = [
  {
    id: "shopify",
    label: "Shopify",
    tested: false,
    secretLabel: "المفتاح السري للتطبيق (Client secret)",
    steps: [
      "من لوحة Shopify افتح Settings ثم Notifications ثم Webhooks، أو من تطبيقك الخاص (Custom app).",
      "أنشئ Webhook للحدث Order creation بصيغة JSON وحط العنوان اللي فوق.",
      "انسخ المفتاح السري الخاص بالتطبيق وحطه هنا. بيتخزن مشفّر ومبيظهرش تاني.",
    ],
  },
  {
    id: "woocommerce",
    label: "WooCommerce",
    tested: false,
    secretLabel: "السر اللي كتبته في الـ Webhook",
    steps: [
      "من لوحة ووردبريس افتح WooCommerce ثم Settings ثم Advanced ثم Webhooks ثم Add webhook.",
      "اختار Topic: Order created، وحط العنوان اللي فوق في Delivery URL، واكتب سر من عندك في خانة Secret.",
      "حط نفس السر هنا. بيتخزن مشفّر ومبيظهرش تاني.",
    ],
  },
  {
    id: "easyorders",
    label: "EasyOrders",
    tested: false,
    secretLabel: "السر اللي طلّعه EasyOrders للـ Webhook",
    steps: [
      "من حسابك في EasyOrders افتح الإعدادات ثم الـ Public API ثم Webhooks ثم Create Webhook.",
      "حط العنوان اللي فوق، وبعد الإنشاء هيطلعلك سر. انسخه وحطه هنا.",
      "شكل الطلب متطابق مع توثيق EasyOrders الرسمي، لكن الربط لسه ما اتجربش على متجر حقيقي. ابعت طلب تجريبي وتأكد إنه وصل قبل ما تعتمد عليه.",
    ],
  },
];

export default function ConnectionsPage() {
  const toast = useToast();
  const [list, setList] = useState<PlatformConnection[] | null>(null);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [welcome, setWelcome] = useState(false);

  const load = useCallback(async () => {
    const r = await listConnectionsAction();
    if (!r.ok) setError(r.error);
    else setList(r.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    // first screen after signup: remember that it was shown, so it appears once and the dashboard setup card takes over
    if (new URLSearchParams(window.location.search).get("welcome") === "1") {
      setWelcome(true);
      void saveSourceStepAction({ platform: "unset", step: 2, skipped: false, done: false });
    }
  }, []);

  async function create(id: string) {
    setBusy(id);
    const r = await connectPlatformAction({ platform: id, secret: null });
    setBusy("");
    if (!r.ok) return toast.push(r.error, "error");
    await load();
  }
  async function saveSecret(id: string) {
    setBusy(id);
    const r = await connectPlatformAction({ platform: id, secret: secrets[id] ?? "" });
    setBusy("");
    if (!r.ok) return toast.push(r.error, "error");
    setSecrets({ ...secrets, [id]: "" });
    toast.push("تم حفظ السر", "success");
    await load();
  }
  async function remove(id: string) {
    setBusy(id);
    const r = await removeConnectionAction(id);
    setBusy("");
    if (!r.ok) return toast.push(r.error, "error");
    toast.push("تم فصل الربط", "success");
    await load();
  }
  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.push("تم النسخ", "success");
    } catch {
      toast.push("انسخ العنوان يدويًا", "error");
    }
  }

  if (error) return <p className="surface p-5 text-[13px] text-ink-soft">{error}</p>;
  if (!list) return <PageSkeleton />;

  return (
    <div className="space-y-5">
      <div>
        {welcome ? <OnboardingSteps kind="setup" current={3} className="mb-4" /> : null}
        {welcome ? (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 p-3">
            <p className="text-[13px] font-semibold text-brand-800">أهلاً بيك. اربط متجرك الأول علشان طلباتك توصل لوحدها.</p>
            <span className="flex gap-2">
              <Link href="/dashboard/setup" className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-3.5 text-[13px] font-semibold text-white hover:bg-brand-700">
                كمّل الإعداد
              </Link>
              <Link href="/dashboard" className="inline-flex h-9 items-center rounded-xl border border-slate-300 bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-slate-50">
                كمّل بعدين
              </Link>
            </span>
          </div>
        ) : null}
        <h1 className="text-xl font-extrabold text-ink">ربط متجرك</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-6 text-ink-mute">
          اربط منصة متجرك وطلباتك هتوصل هنا أول بأول وتظهر في صفحة الطلبات. المنصة هي اللي بتبعت الطلب لعنوان خاص بمتجرك، وأورديرلي بيتأكد من التوقيع قبل ما يقبل أي طلب. الطلب اللي بيوصل مرتين بيتسجل مرة واحدة.
        </p>
      </div>
      <ShopifyPullCard onChanged={load} />
      {PLATFORMS.map((p) => {
        const conn = list.find((c) => c.platform === p.id);
        return (
          <Card key={p.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{p.label}</CardTitle>
                {conn ? <Badge tone="bg-brand-50 text-brand-700 ring-brand-200">متصل</Badge> : <Badge>غير متصل</Badge>}
                {!p.tested ? <Badge tone="bg-amber-50 text-amber-700 ring-amber-200">تجريبي</Badge> : null}
              </div>
              <CardDescription>
                {conn?.lastEventAt ? `آخر طلب وصل: ${new Date(conn.lastEventAt).toLocaleString("ar-EG")}` : "لسه مفيش طلبات وصلت من المنصة دي."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!conn ? (
                <Button type="button" onClick={() => create(p.id)} disabled={busy === p.id}>
                  <Link2 className="h-4 w-4" />
                  إنشاء عنوان الربط
                </Button>
              ) : (
                <>
                  <div>
                    <Label htmlFor={`${p.id}-url`}>عنوان الربط الخاص بمتجرك (اعتبره سر ومتشاركوش)</Label>
                    <div className="flex gap-2">
                      <Input id={`${p.id}-url`} readOnly dir="ltr" value={conn.url} />
                      <Button type="button" variant="outline" aria-label="نسخ العنوان" onClick={() => copy(conn.url)}>
                        <Copy className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <ol className="list-decimal space-y-1 pr-5 text-[13px] leading-6 text-ink-soft">
                    {p.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-full basis-full">
                      <Label htmlFor={`${p.id}-secret`}>{p.secretLabel}</Label>
                      <Input id={`${p.id}-secret`} type="password" autoComplete="off" dir="ltr" value={secrets[p.id] ?? ""} onChange={(e) => setSecrets({ ...secrets, [p.id]: e.target.value })} />
                    </div>
                    <Button type="button" onClick={() => saveSecret(p.id)} disabled={busy === p.id || (secrets[p.id] ?? "").length < 8}>
                      حفظ السر
                    </Button>
                    <Button type="button" variant="outline" onClick={() => remove(p.id)} disabled={busy === p.id}>
                      <Trash2 className="h-4 w-4" />
                      فصل الربط
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
