"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { IS_DEMO } from "@/lib/config";
import { getStoreReviewsAction, submitFeedbackAction, type StoreReview } from "@/app/actions/feedback";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";

function StarsRow({ value, size = "h-4 w-4" }: { value: number; size?: string }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`${value} من 5 نجوم`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn(size, n <= value ? "fill-amber-400 text-amber-600" : "fill-white text-slate-300")} />
      ))}
    </span>
  );
}

/** Public customer reviews on the store page: recent non-archived feedback plus a small write-a-review form. */
export function StoreReviews({ slug }: { slug: string }) {
  const [reviews, setReviews] = useState<StoreReview[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [stars, setStars] = useState(0);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (IS_DEMO) return;
    getStoreReviewsAction(slug).then((r) => {
      if (r.ok) setReviews(r.data);
      setLoaded(true);
    });
  }, [slug]);

  if (IS_DEMO) return null;

  const rated = reviews.filter((r) => r.rating !== null);
  const avg = rated.length ? rated.reduce((sum, r) => sum + (r.rating ?? 0), 0) / rated.length : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    const text = body.trim();
    if (text.length < 3) {
      setError("اكتب رأيك الأول");
      return;
    }
    setSending(true);
    setError("");
    const r = await submitFeedbackAction({ body: text, rating: stars || null, kind: "customer", name, storeSlug: slug });
    setSending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const review: StoreReview = {
      id: r.data.id,
      created_at: new Date().toISOString(),
      body: text,
      rating: stars || null,
      name: name.trim(),
    };
    setReviews((prev) => [review, ...prev]);
    setLoaded(true);
    setDone(true);
    setBody("");
    setStars(0);
    setName("");
  }

  return (
    <section aria-labelledby="reviews-title" className="surface mt-5 p-4">
      <h2 id="reviews-title" className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
        <Star className="h-4 w-4 text-ink-mute" />
        آراء العملاء
      </h2>

      {loaded && rated.length > 0 ? (
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-amber-50 px-3 py-2.5">
          <span className="text-[22px] font-extrabold tabular-nums text-ink">{avg.toFixed(1)}</span>
          <div>
            <StarsRow value={Math.round(avg)} />
            <p className="mt-0.5 text-[11.5px] text-ink-mute">من {rated.length} تقييم</p>
          </div>
        </div>
      ) : null}

      {loaded && reviews.length > 0 ? (
        <ul className="mt-3 space-y-3">
          {reviews.map((r) => (
            <li key={r.id} className="border-t border-slate-100 pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-bold text-ink">{r.name || "عميل المتجر"}</p>
                <div className="flex items-center gap-2">
                  {r.rating ? <StarsRow value={r.rating} size="h-3.5 w-3.5" /> : null}
                  <span className="text-[11px] tabular-nums text-ink-mute">
                    {r.created_at ? new Date(r.created_at).toLocaleDateString("ar-EG", { day: "numeric", month: "short" }) : ""}
                  </span>
                </div>
              </div>
              <p className="mt-1 text-[13px] leading-6 text-ink-soft">{r.body}</p>
            </li>
          ))}
        </ul>
      ) : loaded ? (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[12.5px] text-ink-mute">لسه مفيش آراء، كن أول واحد يقيّم المتجر.</p>
      ) : null}

      {done ? (
        <p role="status" className="mt-4 rounded-xl bg-emerald-50 px-3 py-2.5 text-[13px] font-bold text-emerald-700">
          شكراً، رأيك وصل وظهر فوق ✓
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-2.5 border-t border-slate-100 pt-4" noValidate>
          <p className="text-[13px] font-bold text-ink">اكتب رأيك</p>
          <div className="flex items-center gap-1" role="group" aria-label="تقييمك بالنجوم">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={stars >= n}
                aria-label={`${n} نجوم`}
                onClick={() => setStars(n === stars ? 0 : n)}
                className="rounded p-0.5 transition hover:scale-110"
              >
                <Star className={cn("h-6 w-6", n <= stars ? "fill-amber-400 text-amber-600" : "fill-white text-slate-300")} />
              </button>
            ))}
          </div>
          <Input aria-label="اسمك" placeholder="اسمك الأول (اختياري)" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <Textarea
            aria-label="رأيك"
            placeholder="قول رأيك في المتجر والمنتجات"
            value={body}
            maxLength={2000}
            rows={3}
            onChange={(e) => setBody(e.target.value)}
          />
          {error ? (
            <p role="alert" className="text-[12px] font-semibold text-rose-600">
              {error}
            </p>
          ) : null}
          <Button type="submit" loading={sending}>
            ابعت رأيك
          </Button>
          <p className="text-[11.5px] leading-5 text-ink-mute">رأيك هيظهر على صفحة المتجر للناس بالاسم اللي كتبته، وصاحب المتجر يقدر يشيله في أي وقت.</p>
        </form>
      )}
    </section>
  );
}
