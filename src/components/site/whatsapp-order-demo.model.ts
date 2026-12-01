/** Story data and a small timer state machine for the WhatsApp order demo. No imports, so it is testable anywhere. */

export type Who = "customer" | "merchant";
export type StageIndex = 0 | 1 | 2 | 3 | 4;

export type StoryEvent =
  | { kind: "msg"; id: string; who: Who; text: string; wait: number }
  | { kind: "note"; id: string; text: string; wait: number }
  | { kind: "stage"; id: string; stage: StageIndex; wait: number };

/** Same stage names as the dashboard mock. */
export const STAGES = ["جديد", "مؤكد", "قيد التحضير", "تم الشحن", "تم التسليم"] as const;

/**
 * Fictional data only: no real names, phone numbers, links or prices.
 * `wait` = ms the event waits (a message shows typing dots during its wait) before it appears.
 */
export const EVENTS: readonly StoryEvent[] = [
  { kind: "msg", id: "c1", who: "customer", text: "السلام عليكم، عايزة طقم الأكواب الزجاج. لسه متاح؟", wait: 900 },
  { kind: "msg", id: "m1", who: "merchant", text: "وعليكم السلام، أيوه متاح. الطقم 6 أكواب بـ 320 ج.م.", wait: 1500 },
  { kind: "msg", id: "c2", who: "customer", text: "حلو، هاخد طقمين. والتوصيل لمدينة نصر بكام؟", wait: 1500 },
  { kind: "msg", id: "m2", who: "merchant", text: "التوصيل 50 ج.م، يعني الإجمالي 690 ج.م والدفع عند الاستلام. تمام؟", wait: 1700 },
  { kind: "msg", id: "c3", who: "customer", text: "تمام، أكّد الطلب.", wait: 1300 },
  { kind: "msg", id: "m3", who: "merchant", text: "تمام، هسجّل الطلب وأبعتلك رابط تتابعه منه.", wait: 1500 },
  { kind: "note", id: "n1", text: "التاجر بيسجّل الطلب في Orderly بنفسه", wait: 1100 },
  { kind: "stage", id: "s0", stage: 0, wait: 800 },
  { kind: "stage", id: "s1", stage: 1, wait: 1700 },
  { kind: "stage", id: "s2", stage: 2, wait: 1700 },
  { kind: "stage", id: "s3", stage: 3, wait: 1700 },
  { kind: "stage", id: "s4", stage: 4, wait: 1700 },
  { kind: "msg", id: "c4", who: "customer", text: "وصلني الطلب، شكرًا!", wait: 1300 },
];

export const totalDuration = (events: readonly StoryEvent[] = EVENTS) => events.reduce((sum, e) => sum + e.wait, 0);

/** Highest stage reached after `step` events were applied; -1 before the order card exists. */
export function stageAt(step: number, events: readonly StoryEvent[] = EVENTS): number {
  let stage = -1;
  for (let i = 0; i < Math.min(step, events.length); i++) {
    const e = events[i];
    if (e.kind === "stage") stage = e.stage;
  }
  return stage;
}

export type StageState = "done" | "current" | "todo";

/** Once the last stage is reached every stage reads as done (delivered). */
export function stageStates(stage: number, count: number = STAGES.length): StageState[] {
  return Array.from({ length: count }, (_, j): StageState => (stage >= count - 1 || j < stage ? "done" : j === stage ? "current" : "todo"));
}

export type Phase = "shown" | "typing" | "pending";

/** `typing` = the item at `index` is a message and playback has started. */
export function phaseOf(index: number, step: number, typing: boolean): Phase {
  if (index < step) return "shown";
  if (index === step && typing) return "typing";
  return "pending";
}

/* ---------- stepper ---------- */

export type Clock = { now(): number; set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };

export type Cause = "tick" | "reset" | "complete";
export type Stepper = {
  readonly step: number;
  readonly playing: boolean;
  play(): void;
  pause(): void;
  reset(): void;
  complete(): void;
  dispose(): void;
};

/**
 * Applies events one by one. Pausing remembers the time left for the pending event, so resume never skips or restarts it.
 * At most one timer exists at any time; dispose() leaves none.
 */
export function createStepper(opts: {
  events: readonly StoryEvent[];
  clock: Clock;
  onChange: (step: number, cause: Cause) => void;
}): Stepper {
  const { events, clock, onChange } = opts;
  let step = 0;
  let playing = false;
  let handle: unknown = null;
  let startedAt = 0;
  let remaining = events.length ? events[0].wait : 0;

  const disarm = () => {
    if (handle !== null) {
      clock.clear(handle);
      handle = null;
    }
  };
  const arm = () => {
    startedAt = clock.now();
    handle = clock.set(fire, remaining);
  };
  function fire() {
    handle = null;
    step += 1;
    const more = step < events.length;
    remaining = more ? events[step].wait : 0;
    if (!more) playing = false;
    else if (playing) arm();
    onChange(step, "tick");
  }

  return {
    get step() {
      return step;
    },
    get playing() {
      return playing;
    },
    play() {
      if (playing || step >= events.length) return;
      playing = true;
      arm();
    },
    pause() {
      if (!playing) return;
      playing = false;
      if (handle !== null) remaining = Math.max(0, remaining - (clock.now() - startedAt));
      disarm();
    },
    reset() {
      playing = false;
      disarm();
      step = 0;
      remaining = events.length ? events[0].wait : 0;
      onChange(0, "reset");
    },
    complete() {
      playing = false;
      disarm();
      step = events.length;
      remaining = 0;
      onChange(step, "complete");
    },
    dispose() {
      playing = false;
      disarm();
    },
  };
}
