import { describe, expect, it } from "vitest";
import { EVENTS, STAGES, createStepper, phaseOf, stageAt, stageStates, totalDuration, type Clock } from "@/components/site/whatsapp-order-demo.model";

function fakeClock() {
  let t = 0;
  let id = 0;
  const q = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = {
    now: () => t,
    set: (fn, ms) => {
      q.set(++id, { at: t + ms, fn });
      return id;
    },
    clear: (h) => void q.delete(h as number),
  };
  return {
    clock,
    pending: () => q.size,
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        let k = -1;
        let at = Infinity;
        for (const [key, v] of q) if (v.at <= end && v.at < at) { k = key; at = v.at; }
        if (k < 0) break;
        const { fn } = q.get(k)!;
        q.delete(k);
        t = at;
        fn();
      }
      t = end;
    },
  };
}

function make() {
  const c = fakeClock();
  const log: Array<[number, string]> = [];
  const s = createStepper({ events: EVENTS, clock: c.clock, onChange: (n, cause) => log.push([n, cause]) });
  return { c, s, log };
}

describe("story data", () => {
  it("is well formed, fictional, and short", () => {
    const ids = EVENTS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(EVENTS.every((e) => e.wait > 0)).toBe(true);
    expect(EVENTS.flatMap((e) => (e.kind === "stage" ? [e.stage] : []))).toEqual([0, 1, 2, 3, 4]);
    expect(STAGES).toHaveLength(5);
    expect(EVENTS[0]).toMatchObject({ kind: "msg", who: "customer" });
    expect(EVENTS.some((e) => "text" in e && /https?:|www\.|\d{9,}/.test(e.text))).toBe(false); // no links or phone-like numbers
    expect(totalDuration()).toBeLessThan(25_000); // one short pass; the section loops it with a hold at the end
  });
  it("derives stage states", () => {
    expect(stageStates(-1)).toEqual(["todo", "todo", "todo", "todo", "todo"]);
    expect(stageStates(2)).toEqual(["done", "done", "current", "todo", "todo"]);
    expect(stageStates(4)).toEqual(["done", "done", "done", "done", "done"]);
  });
  it("finds the stage after n events", () => {
    expect(stageAt(0)).toBe(-1);
    expect(stageAt(EVENTS.findIndex((e) => e.id === "s0") + 1)).toBe(0);
    expect(stageAt(EVENTS.length)).toBe(4);
  });
  it("phases", () => {
    expect(phaseOf(0, 3, true)).toBe("shown");
    expect(phaseOf(3, 3, true)).toBe("typing");
    expect(phaseOf(3, 3, false)).toBe("pending");
    expect(phaseOf(4, 3, true)).toBe("pending");
  });
});

describe("stepper", () => {
  it("plays every event once at its time, then stops with no timer", () => {
    const { c, s, log } = make();
    s.play();
    c.advance(totalDuration() - 1);
    expect(s.step).toBe(EVENTS.length - 1);
    c.advance(1);
    expect(s.step).toBe(EVENTS.length);
    expect(s.playing).toBe(false);
    expect(c.pending()).toBe(0);
    expect(log.every(([, cause]) => cause === "tick")).toBe(true);
  });
  it("does not double-arm", () => {
    const { c, s } = make();
    s.play();
    s.play();
    expect(c.pending()).toBe(1);
  });
  it("pause keeps the time left and never skips ahead", () => {
    const { c, s } = make();
    const w0 = EVENTS[0].wait;
    s.play();
    c.advance(w0 - 100);
    s.pause();
    expect(c.pending()).toBe(0);
    c.advance(60_000); // hidden tab / offscreen for a long time
    expect(s.step).toBe(0);
    s.play();
    c.advance(99);
    expect(s.step).toBe(0);
    c.advance(1);
    expect(s.step).toBe(1);
  });
  it("pause right after an event starts the next wait from full", () => {
    const { c, s } = make();
    s.play();
    c.advance(EVENTS[0].wait);
    s.pause();
    s.play();
    c.advance(EVENTS[1].wait - 1);
    expect(s.step).toBe(1);
    c.advance(1);
    expect(s.step).toBe(2);
  });
  it("reset restarts from the first event", () => {
    const { c, s, log } = make();
    s.play();
    c.advance(5000);
    s.reset();
    expect(s.step).toBe(0);
    expect(c.pending()).toBe(0);
    expect(log[log.length - 1]).toEqual([0, "reset"]);
    s.play();
    c.advance(EVENTS[0].wait);
    expect(s.step).toBe(1);
  });
  it("complete (reduced motion) jumps to the end with no timer", () => {
    const { c, s, log } = make();
    s.play();
    c.advance(2000);
    s.complete();
    expect(s.step).toBe(EVENTS.length);
    expect(c.pending()).toBe(0);
    expect(log[log.length - 1]).toEqual([EVENTS.length, "complete"]);
  });
  it("dispose leaves no timer", () => {
    const { c, s } = make();
    s.play();
    s.dispose();
    expect(c.pending()).toBe(0);
  });
});
