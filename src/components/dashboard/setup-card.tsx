"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { getSourceStateAction, requestPlatformAction, saveSourceStepAction } from "@/app/actions/sources";
import { listPullAction } from "@/app/actions/platform-pull";
import { listConnectionsAction } from "@/app/actions/platforms";
import type { SourcePlatform } from "@/lib/source-types";

const STEPS = ["المتجر", "مصدر الطلبات", "الربط", "الشحن"] as const;
const CHOICES: { id: SourcePlatform; label: string; note: string }[] = [
  { id: "shopify", label: "Shopify", note: "متجر على شوبيفاي" },
  { id: "woocommerce", label: "WooCommerce", note: "متجر ووردبريس" },
  { id: "easyorders", label: "EasyOrders", note: "إيزي أوردرز" },
  { id: "qumra", label: "Qumra", note: "قمرة" },
  { id: "other", label: "منصة تانية", note: "قولنا اسمها" },
  { id: "social", label: "سوشيال ميديا وواتساب", note: "من غير منصة، تسجّل الطلب بنفسك" },
];

type View = { platform: SourcePlatform; step: number; skipped: boolean; done: boolean };

export function SetupCard() {
  const toast = useToast();
  const router = useRouter();
  const [view, setView] = useState<View | null>(null);
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const [linked, setLinked] = useState<boolean | null>(null);
  const stepNow = view?.step ?? 0;
  const platformNow = view?.platform ?? "unset";
  useEffect(() => {
    // "linked" means an order really arrived from the platform (webhook) or a pull worked, not just that a platform was picked
    if (stepNow !== 3 || !(platformNow === "shopify" || platformNow === "woocommerce" || platformNow === "easyorders")) return;
    let live = true;
    Promise.all([listConnectionsAction(), platformNow === "shopify" ? listPullAction() : Promise.resolve(null)]).then(([c, pull]) => {
      if (!live) return;
      const hook = c.ok && c.data.some((x) => x.platform === platformNow && x.lastEventAt);
      const pulled = !!pull && pull.ok && pull.data.some((x) => x.platform === "shopify" && x.lastStatus === "ok");
      setLinked(hook || pulled);
    });
    return () => {
      live = false;
    };
  }, [stepNow, platformNow]);

  useEffect(() => {
    let live = true;
    getSourceStateAction().then((r) => {
      if (!live) return;
      // a new merchant lands on the connect screen first (skippable)
      if (r.ok && r.data === null) {
        router.replace("/dashboard/connections?welcome=1");
        return;
      }
      setView(r.ok ? (r.data ?? { platform: "unset", step: 1, skipped: false, done: false }) : null);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, [router]);

  if (!ready || !view || view.done) return null;

  function save(next: View) {
    const before = view;
    setView(next);
    start(async () => {
      const r = await saveSourceStepAction(next);
      if (!r.ok) {
        setView(before);
        toast.push(r.error, "error");
      }
    });
  }

  if (view.skipped) {
    return (
      <div className="surface flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-[13px] text-ink-soft">إعداد مصدر الطلبات لسه ما اتكملش.</p>
        <Button size="sm" variant="subtle" onClick={() => save({ ...view, skipped: false })}>
          كمّل الإعداد
        </Button>
      </div>
    );
  }

  const step = Math.min(Math.max(view.step, 1), 4);
  const chosen = CHOICES.find((c) => c.id === view.platform);

  return (
    <section className="surface space-y-4 p-4 sm:p-5" aria-label="إعداد المتجر">
      <ol className="flex items-center gap-2 text-[12px]">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const state = n < step ? "done" : n === step ? "now" : "next";
          return (
            <li key={label} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  "grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold",
                  state === "done" && "bg-brand-600 text-white",
                  state === "now" && "bg-brand-50 text-brand-700 ring-1 ring-brand-600",
                  state === "next" && "bg-slate-100 text-ink-mute",
                )}
              >
                {state === "done" ? <Check className="h-3.5 w-3.5" /> : n}
              </span>
              <span className={cn("hidden truncate sm:block", state === "now" ? "font-bold text-ink" : "text-ink-mute")}>{label}</span>
              {n < 4 ? <span className="h-px flex-1 bg-slate-200" aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>

      {step === 1 ? (
        <div className="space-y-3">
          <h2 className="text-[15px] font-bold text-ink">متجرك</h2>
          <p className="text-[13px] text-ink-soft">راجع اسم المتجر ورابطه من صفحة المتجر، وبعدين كمّل.</p>
          <div className="flex flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:justify-center [&>*]:whitespace-nowrap [&>*]:px-2.5 sm:[&>*]:flex-none sm:[&>*]:px-3.5">
            <Link href="/dashboard/store" className="inline-flex h-9 items-center rounded-xl border border-slate-300 px-3.5 text-[13px] font-semibold text-ink hover:bg-slate-50">
              فتح صفحة المتجر
            </Link>
            <Button size="sm" onClick={() => save({ ...view, step: 2 })} loading={pending}>
              التالي
            </Button>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-3">
          <h2 className="text-[15px] font-bold text-ink">طلباتك بتيجي منين؟</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => save({ ...view, platform: c.id })}
                aria-pressed={view.platform === c.id}
                className={cn(
                  "rounded-xl border p-3 text-right transition",
                  view.platform === c.id ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:border-slate-300",
                )}
              >
                <span className="block text-[14px] font-bold text-ink">{c.label}</span>
                <span className="block text-[12px] text-ink-mute">{c.note}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:justify-center [&>*]:whitespace-nowrap [&>*]:px-2.5 sm:[&>*]:flex-none sm:[&>*]:px-3.5">
            <Button size="sm" variant="ghost" onClick={() => save({ ...view, step: 1 })}>
              رجوع
            </Button>
            <Button size="sm" disabled={view.platform === "unset"} onClick={() => save({ ...view, step: 3 })} loading={pending}>
              التالي
            </Button>
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="space-y-3">
          <h2 className="text-[15px] font-bold text-ink">الربط{chosen ? `: ${chosen.label}` : ""}</h2>
          {view.platform === "social" ? (
            <p className="text-[13px] leading-6 text-ink-soft">
              لما يجيلك طلب على واتساب أو فيسبوك أو إنستجرام، سجّله من زر &quot;تسجيل طلب يدوي&quot; وهيظهر مع باقي طلباتك، وتقدر تبعت للعميل رابط يتابع منه.
            </p>
          ) : view.platform === "other" ? (
            <div className="space-y-2">
              <p className="text-[13px] leading-6 text-ink-soft">اكتب اسم المنصة اللي بتبيع عليها، وهنبلغك لما نضيفها.</p>
              <div className="flex gap-2">
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="اسم المنصة" aria-label="اسم المنصة" />
                <Button
                  size="sm"
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await requestPlatformAction({ name });
                      if (r.ok) {
                        setName("");
                        toast.push("وصلنا طلبك", "success");
                      } else toast.push(r.error, "error");
                    })
                  }
                >
                  إرسال
                </Button>
              </div>
            </div>
          ) : view.platform === "shopify" || view.platform === "woocommerce" || view.platform === "easyorders" ? (
            <div className="space-y-2">
              <p className="text-[13px] leading-6 text-ink-soft">اربط {chosen?.label} علشان طلباتك توصل هنا لوحدها.</p>
              <Link href="/dashboard/connections" className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-3.5 text-[13px] font-semibold text-white hover:bg-brand-700">
                ربط {chosen?.label}
              </Link>
              <p className="text-[12px] text-ink-mute">{linked === true ? "الربط شغال ووصلت طلبات منه." : "لسه ما وصلش أي طلب من المنصة دي."}</p>
            </div>
          ) : (
            <p className="text-[13px] leading-6 text-ink-soft">
              الربط التلقائي مع {chosen?.label} لسه مش متاح. سجّل الطلبات يدوي دلوقتي، وهنفعّل الربط لما يجهز.
            </p>
          )}
          <div className="flex flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:justify-center [&>*]:whitespace-nowrap [&>*]:px-2.5 sm:[&>*]:flex-none sm:[&>*]:px-3.5">
            <Button size="sm" variant="ghost" onClick={() => save({ ...view, step: 2 })}>
              رجوع
            </Button>
            <Button size="sm" onClick={() => save({ ...view, step: 4 })} loading={pending}>
              {(view.platform === "shopify" || view.platform === "woocommerce" || view.platform === "easyorders") && linked !== true ? "كمّل من غير ربط" : "التالي"}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="space-y-3">
          <h2 className="text-[15px] font-bold text-ink">الشحن</h2>
          <p className="text-[13px] leading-6 text-ink-soft">حدد سعر الشحن من صفحة المتجر لو بتبيع أونلاين، أو اكتبه في كل طلب يدوي.</p>
          <div className="flex flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:justify-center [&>*]:whitespace-nowrap [&>*]:px-2.5 sm:[&>*]:flex-none sm:[&>*]:px-3.5">
            <Button size="sm" variant="ghost" onClick={() => save({ ...view, step: 3 })}>
              رجوع
            </Button>
            <Link href="/dashboard/orders/new" className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-300 px-3.5 text-[13px] font-semibold text-ink hover:bg-slate-50">
              تسجيل طلب يدوي
            </Link>
            <Button size="sm" onClick={() => {
                save({ ...view, done: true });
                router.push("/dashboard");
              }} loading={pending}>
              خلصت الإعداد
            </Button>
          </div>
        </div>
      ) : null}

      <div className="text-left">
        <button type="button" className="text-[12px] font-semibold text-ink-mute underline-offset-4 hover:underline" onClick={() => save({ ...view, skipped: true })}>
          أكمل بعدين
        </button>
      </div>
    </section>
  );
}
