"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Lightbulb, Send, Star, X } from "lucide-react";
import { IS_DEMO } from "@/lib/config";
import { rateFeedbackAction, submitFeedbackAction } from "@/app/actions/feedback";
import { cn } from "@/lib/utils";

const IDEAS = [
  "ميزة نفسك تشوفها في متجرك",
  "حاجة وقفتك أو مش واضحة",
  "مشكلة واجهتك وانت بتستخدم الموقع",
  "رأيك في الشكل أو الألوان",
  "ملاحظة عن تجربة الطلب أو الدفع",
  "اقتراح يخلي الموقع أسرع أو أسهل",
  "أي فكرة جديدة حتى لو صغيرة",
];

type Stage = "form" | "sending" | "rate" | "done";

/** صندوق الآراء: one short message per visitor, separate from support tickets. */
export function FeedbackWidget() {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>("form");
  const [typed, setTyped] = useState(false);
  const [body, setBody] = useState("");
  const [rating, setRating] = useState(0);
  const [sentId, setSentId] = useState<string | null>(null);
  const [sentToken, setSentToken] = useState<string | null>(null);
  const [error, setError] = useState("");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (!open) return;
    setTyped(false);
    const t = setTimeout(() => setTyped(true), 900);
    timers.current.push(t);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  function close() {
    setOpen(false);
    timers.current.forEach(clearTimeout);
    setTimeout(() => {
      setStage("form");
      setBody("");
      setRating(0);
      setSentId(null);
      setSentToken(null);
      setError("");
    }, 250);
  }

  async function send() {
    if (body.trim().length < 3) {
      setError("اكتب رأيك الأول");
      return;
    }
    setError("");
    setStage("sending");
    let id: string | null = null;
    if (!IS_DEMO) {
      const r = await submitFeedbackAction({ body, rating: rating || null, kind: "visitor", storeSlug: "" });
      if (!r.ok) {
        setStage("form");
        setError(r.error);
        return;
      }
      id = r.data.id;
      setSentToken(r.data.token);
    }
    setSentId(id);
    // No rating picked while typing: ask for one as an optional follow-up step.
    if (rating === 0) {
      setStage("rate");
      return;
    }
    timers.current.push(setTimeout(() => setStage("done"), 900));
    timers.current.push(setTimeout(() => close(), 3400));
  }

  async function rate(n: number) {
    setRating(n);
    setStage("sending");
    if (!IS_DEMO && sentId && sentToken) {
      const r = await rateFeedbackAction(sentId, sentToken, n);
      if (!r.ok) {
        setStage("rate");
        setError(r.error);
        return;
      }
    }
    timers.current.push(setTimeout(() => setStage("done"), 700));
    timers.current.push(setTimeout(() => close(), 3000));
  }

  // Owner ask (2 Dec 2026): no feedback box inside the admin area.
  if (pathname.startsWith("/admin")) return null;

  return (
    <>
      {open ? (
        <div className="fixed bottom-3 right-3 left-3 z-50 flex max-h-[80vh] flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl sm:bottom-24 sm:left-auto sm:right-5 sm:w-[360px]" role="dialog" aria-label="صندوق الآراء">
          <div className="flex items-center gap-2 bg-[#0f1c24] px-4 py-3.5">
            <Lightbulb className="h-[18px] w-[18px] text-amber-400" aria-hidden />
            <p className="flex-1 text-[14px] font-extrabold text-white">فريق دعم Orderly</p>
            <button type="button" onClick={close} aria-label="إغلاق" className="rounded-lg p-1 text-slate-400 transition hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          {stage === "form" ? (
            <>
              <div className="flex-1 overflow-y-auto p-4">
                <div className="mb-2 flex items-center gap-2">
                  <span className="grid h-7 w-7 place-items-center rounded-xl bg-amber-400">
                    <Lightbulb className="h-4 w-4 text-[#0f1c24]" aria-hidden />
                  </span>
                  <span className="text-[11px] font-bold text-[#566770]">فريق دعم Orderly</span>
                </div>
                {typed ? (
                  <div className="max-w-[92%] rounded-2xl rounded-br-md bg-stone-100 px-4 py-3 text-[13px] leading-7 text-stone-700">
                    <b className="text-[#0f1c24]">اهلا بيك</b>
                    <br />
                    دي مساحتك معانا. لو جربت Orderly وعندك رأي أو فكرة أو ملاحظة، احنا بنسمعك بجد. كل رسالة بتتقري وبتساعدنا نطور المنصة.
                    <br />
                    <b className="text-[#0f1c24]">ممكن تقولنا مثلًا:</b>
                    <span className="mt-2 flex flex-col items-start gap-1.5">
                      {IDEAS.map((idea) => (
                        <span key={idea} className="w-fit rounded-full border border-amber-300 bg-amber-50 px-3 py-0.5 text-[11.5px] font-bold text-amber-800">
                          {idea}
                        </span>
                      ))}
                    </span>
                    <br />
                    اكتب اللي في بالك براحتك، من غير ترتيب ولا رسميات.
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 rounded-2xl bg-stone-100 px-4 py-3.5" aria-label="بيكتب">
                    <i className="h-1.5 w-1.5 rounded-full bg-stone-400 opacity-40" />
                    <i className="h-1.5 w-1.5 rounded-full bg-stone-400 opacity-60" />
                    <i className="h-1.5 w-1.5 rounded-full bg-stone-400 opacity-90" />
                  </div>
                )}
              </div>
              <div className="border-t border-stone-100 p-3">
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value.slice(0, 2000))}
                  placeholder="اكتب رأيك هنا..."
                  rows={3}
                  className="w-full resize-none rounded-2xl border border-stone-300 px-3.5 py-2.5 text-[13px] text-[#0f1c24] outline-none focus:border-amber-400"
                />
                {body.trim().length > 0 ? (
                  <div className="mt-2 flex flex-col items-center gap-1 border-t border-dashed border-stone-200 pt-2.5">
                    <span className="text-[11px] font-bold text-amber-800">قيّم تجربتك</span>
                    <span className="flex gap-1" dir="ltr" role="radiogroup" aria-label="قيّم تجربتك من 5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} من 5`} onClick={() => setRating(n === rating ? 0 : n)}>
                          <Star className={cn("h-6 w-6", n <= rating ? "fill-amber-400 text-amber-600" : "fill-white text-amber-600")} />
                        </button>
                      ))}
                    </span>
                  </div>
                ) : null}
                <div className="mt-2.5 flex items-center gap-2.5">
                  <button type="button" onClick={() => void send()} className="feedback-send flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#0f1c24] text-[14px] font-extrabold text-white transition hover:bg-[#1a2c37]">
                    <Send className="h-4 w-4" aria-hidden />
                    ارسال
                  </button>
                  <span className="text-center text-[11px] font-semibold leading-4 text-stone-400">
                    رسالة واحدة بس
                    <br />
                    لكل زائر
                  </span>
                </div>
                {error ? <p className="mt-2 text-center text-[12px] font-bold text-red-600">{error}</p> : null}
              </div>
            </>
          ) : stage === "rate" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8">
              <h2 className="text-[18px] font-black text-[#0f1c24]">وصل رأيك، شكرًا ليك</h2>
              <p className="text-[13px] leading-6 text-stone-600">تحب تقيّم تجربتك؟ خطوة اختيارية وتاخد ثانية.</p>
              <span className="mt-1 flex gap-1.5" dir="ltr" role="radiogroup" aria-label="قيّم تجربتك من 5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} من 5`} onClick={() => void rate(n)}>
                    <Star className={cn("h-8 w-8", n <= rating ? "fill-amber-400 text-amber-600" : "fill-white text-amber-600")} />
                  </button>
                ))}
              </span>
              {error ? <p className="text-[12px] font-bold text-rose-600">{error}</p> : null}
              <button type="button" onClick={() => { setStage("done"); timers.current.push(setTimeout(() => close(), 2000)); }} className="mt-1 text-[12px] font-bold text-stone-400 underline underline-offset-4 transition hover:text-stone-600">
                تخطي
              </button>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center p-10">
              {stage === "sending" ? (
                <span className="h-14 w-14 animate-spin rounded-full border-2 border-amber-300 border-t-transparent" aria-label="بيتم الإرسال" />
              ) : (
                <h2 className="animate-pulse text-[22px] font-black text-[#0f1c24]">وصل رأيك</h2>
              )}
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="قول رأيك"
          className="feedback-launcher fixed bottom-5 right-5 z-40 grid h-12 w-12 place-items-center rounded-2xl bg-[#0f1c24] text-amber-400 shadow-lift transition hover:scale-105"
        >
          <Lightbulb className="h-5.5 w-5.5" aria-hidden />
        </button>
      )}
    </>
  );
}
