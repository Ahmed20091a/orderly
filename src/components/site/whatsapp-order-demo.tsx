"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ClipboardList } from "lucide-react";
import { cn } from "@/lib/utils";
import { motionReduced } from "@/lib/motion-pref";
import { EVENTS, STAGES, createStepper, phaseOf, stageAt, stageStates, type Clock, type Stepper } from "./whatsapp-order-demo.model";

const TOTAL = EVENTS.length;
const RESTART_AFTER_MS = 2200; // hold the finished story on screen, then start over
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const browserClock: Clock = {
  now: () => performance.now(),
  set: (fn, ms) => window.setTimeout(fn, ms),
  clear: (h) => window.clearTimeout(h as number),
};

/**
 * WhatsApp conversation to order card, shown as the product flow. No network, no WhatsApp integration.
 * Server HTML and no-JS: the complete story, readable. After mount (motion allowed): plays and loops while in view,
 * pausing offscreen or in a hidden tab. Reduced motion (OS or site switch, live): complete static story.
 * ol/dl on purpose: globals.css animates every `main ul > li`.
 */
export function WhatsappOrderDemo() {
  const [reduced, setReduced] = useState<boolean | null>(null); // null = not read yet (server render)
  const [step, setStep] = useState(TOTAL); // events applied; starts complete so server HTML is the full story
  const [fresh, setFresh] = useState(-1); // index of the event that just arrived (drives its one entrance)
  const [started, setStarted] = useState(false);
  const [inView, setInView] = useState(false);
  const [docVisible, setDocVisible] = useState(true);

  const stageRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLOListElement>(null);
  const stepperRef = useRef<Stepper | null>(null);
  const startedRef = useRef(false);

  const getStepper = useCallback(() => {
    if (!stepperRef.current) {
      stepperRef.current = createStepper({
        events: EVENTS,
        clock: browserClock,
        onChange: (s, cause) => {
          setStep(s);
          setFresh(cause === "tick" ? s - 1 : -1);
        },
      });
    }
    return stepperRef.current;
  }, []);

  // 1. motion preference: OS media query + the in-site class on <html>, both live
  useIsoLayoutEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(motionReduced());
    apply();
    if (mq.addEventListener) mq.addEventListener("change", apply);
    else mq.addListener(apply);
    const mo = new MutationObserver(apply);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", apply);
      else mq.removeListener(apply);
      mo.disconnect();
    };
  }, []);

  // 2. preference -> story state (before paint)
  useIsoLayoutEffect(() => {
    if (reduced === null) return;
    const s = getStepper();
    if (reduced) s.complete();
    else if (!startedRef.current) s.reset(); // wait for first sight
  }, [reduced, getStepper]);

  // 3. tab visibility
  useEffect(() => {
    const on = () => setDocVisible(document.visibilityState === "visible");
    on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  // 4. in view: a 12% inset band so a tall stage on a phone still counts while any part is on screen
  useEffect(() => {
    const el = stageRef.current;
    if (reduced !== false || !el) return;
    if (!("IntersectionObserver" in window)) {
      // legacy browsers: play right away rather than leave the story hidden
      setInView(true);
      startedRef.current = true;
      setStarted(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        setInView(last.isIntersecting);
        if (last.isIntersecting && !startedRef.current) {
          startedRef.current = true;
          setStarted(true);
        }
      },
      { rootMargin: "-12% 0px -12% 0px", threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);

  const anim = reduced === false;
  const finished = step >= TOTAL;
  const running = anim && started && inView && docVisible && !finished;

  // 5. run / pause the stepper
  useEffect(() => {
    const s = stepperRef.current;
    if (!s) return;
    if (running) s.play();
    else s.pause();
  }, [running]);

  // 6. loop: once the story finishes, hold the last frame, then start over
  useEffect(() => {
    if (!anim || !started || !inView || !docVisible || !finished) return;
    const h = window.setTimeout(() => getStepper().reset(), RESTART_AFTER_MS);
    return () => window.clearTimeout(h);
  }, [anim, started, inView, docVisible, finished, getStepper]);

  // 6b. phone: keep the newest visible message in view inside the capped conversation window
  useEffect(() => {
    const el = chatRef.current;
    if (!el || !anim || !started) return;
    const items = el.querySelectorAll("li");
    let last: HTMLElement | null = null;
    items.forEach((li) => {
      if (!li.classList.contains("wad-pending")) last = li as HTMLElement;
    });
    if (!last) return;
    const box = el.getBoundingClientRect();
    const target = (last as HTMLElement).getBoundingClientRect();
    if (target.bottom > box.bottom - 8) el.scrollTop += target.bottom - box.bottom + 8;
  }, [step, anim, started]);

  // 7. unmount: no timers survive
  useEffect(
    () => () => {
      stepperRef.current?.dispose();
      stepperRef.current = null;
    },
    [],
  );

  const stage = stageAt(step, EVENTS);
  const states = stageStates(stage, STAGES.length);
  const freshEv = fresh >= 0 ? EVENTS[fresh] : undefined;
  const cardPending = anim && stage < 0;
  const cardFresh = freshEv?.kind === "stage" && freshEv.stage === 0;
  const popStage = freshEv?.kind === "stage" ? freshEv.stage : -1;

  const itemClass = (i: number) => {
    if (!anim) return "";
    const phase = phaseOf(i, step, started && EVENTS[i].kind === "msg");
    return phase === "pending" ? "wad-pending" : phase === "typing" ? "wad-typing-on" : i === fresh ? "wad-fresh" : "";
  };

  return (
    <section id="whatsapp-demo" aria-labelledby="wad-h" className="border-y border-slate-200/80 bg-white">
      <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
        <div dir="rtl" lang="ar-EG" className="wad wad-panel">
          <div className="me-auto max-w-2xl min-w-0">
            <p className="text-[12px] font-bold tracking-wide text-brand-700">من المحادثة للطلب</p>
            <h2 id="wad-h" className="mt-2 text-balance text-3xl font-extrabold leading-[1.3] text-ink">
              شوف محادثة واتساب وهي بتتحوّل لطلب منظم لحد التسليم
            </h2>
            <p className="mt-3 text-[14.5px] leading-8 text-ink-soft">
              العميل بيسأل ويتفق على الطلب في المحادثة، والتاجر بيسجّله في Orderly ويحدّث حالته من لوحته لحد ما يوصل.
            </p>
          </div>

          <div ref={stageRef} className="mt-9 min-w-0">
            <div className="grid gap-4 md:grid-cols-[1.1fr_.9fr] md:items-start">
              {/* conversation */}
              <div className="wad-window mx-auto w-full max-w-md md:max-w-none" role="group" aria-label="محادثة واتساب بين العميلة والتاجر">
                <div className="wad-head">
                  <span className="wad-avatar" aria-hidden>
                    ن
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-bold">ندى</p>
                  </div>
                </div>
                <ol ref={chatRef} className={cn("wad-chat", anim && started && "wad-chat-scroll")}>
                  {EVENTS.map((ev, i) => {
                    if (ev.kind === "stage") return null;
                    if (ev.kind === "note") {
                      return (
                        <li key={ev.id} className={cn("wad-note-row", itemClass(i))}>
                          <span className="wad-note">{ev.text}</span>
                        </li>
                      );
                    }
                    return (
                      <li key={ev.id} className={cn("wad-row", ev.who === "customer" ? "wad-row-c" : "wad-row-m", itemClass(i))}>
                        <span className="wad-typing" aria-hidden>
                          <span className="wad-d" />
                          <span className="wad-d" />
                          <span className="wad-d" />
                        </span>
                        <p className="wad-bubble">
                          <span className="sr-only">{ev.who === "customer" ? "العميلة: " : "التاجر: "}</span>
                          {ev.text}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* order card */}
              <div className={cn("wad-cardwrap mx-auto w-full max-w-md md:max-w-none", cardPending && "wad-pending", cardFresh && "wad-fresh")}>
                {anim ? (
                  <div className="wad-slot" aria-hidden>
                    <span>الطلب هيظهر هنا بعد ما التاجر يسجّله</span>
                  </div>
                ) : null}

                <div className="wad-card" role="group" aria-label="بطاقة الطلب في Orderly">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
                      <ClipboardList className="h-4 w-4 text-brand-700" aria-hidden />
                      تفاصيل الطلب
                    </p>
                  </div>
                  <p className="mt-1 text-[12px] text-ink-mute">العميلة: ندى · مدينة نصر</p>
                  <dl className="wad-lines">
                    <div>
                      <dt>طقم أكواب زجاج × 2</dt>
                      <dd>640 ج.م</dd>
                    </div>
                    <div>
                      <dt>التوصيل</dt>
                      <dd>50 ج.م</dd>
                    </div>
                    <div className="wad-total">
                      <dt>الإجمالي (الدفع عند الاستلام)</dt>
                      <dd>690 ج.م</dd>
                    </div>
                  </dl>
                  <p className="wad-pill">الحالة: {STAGES[Math.max(stage, 0)]}</p>
                  <ol className="wad-track" aria-label="مراحل الطلب">
                    {STAGES.map((label, j) => {
                      const st = states[j];
                      return (
                        <li key={label} className={cn("wad-step", `wad-step-${st}`)} aria-current={st === "current" ? "step" : undefined}>
                          <span className={cn("wad-mark", popStage === j && "wad-pop")} aria-hidden>
                            {st === "done" ? <Check className="h-3.5 w-3.5" /> : st === "current" ? <span className="wad-core" /> : null}
                          </span>
                          <span className="wad-steplabel">{label}</span>
                          {st === "done" ? <span className="sr-only"> (تمّت)</span> : null}
                        </li>
                      );
                    })}
                  </ol>
                  <p className="mt-4 text-[12px] leading-6 text-ink-mute">العميل بيتابع من رابط، والتاجر هو اللي بيحدّث الحالة من لوحته.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
