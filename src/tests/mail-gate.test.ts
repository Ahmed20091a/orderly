import { describe, expect, it } from "vitest";
import { MAIL_DAY_HARD, MAIL_NOTICE_DAY, reserveMail } from "@/lib/mail-gate";

/** A limiter that behaves like consume_rate_limit: each call is atomic (one synchronous increment), answers arrive later. */
function atomicLimiter() {
  const used: Record<string, number> = {};
  const limiter = (async (scope: string, _id: string, limit: number) => {
    used[scope] = (used[scope] ?? 0) + 1;
    const ok = used[scope] <= limit;
    await new Promise((r) => setTimeout(r, Math.random() * 3));
    return ok ? { ok: true, remaining: 0 } : { ok: false, retryAfterSeconds: 1, reason: "limited" as const };
  }) as never;
  return { limiter, used };
}

describe("shared daily mail budget", () => {
  it("600 concurrent mixed reservations never pass the hard budget or the notice budget", async () => {
    const { limiter } = atomicLimiter();
    const kinds = Array.from({ length: 600 }, (_, i) => (i % 2 === 0 ? "notice" : "code") as "notice" | "code");
    const results = await Promise.all(kinds.map((k) => reserveMail(k, limiter)));
    const granted = results.filter(Boolean).length;
    const notices = results.filter((ok, i) => ok && kinds[i] === "notice").length;
    expect(granted).toBeLessThanOrEqual(MAIL_DAY_HARD);
    expect(notices).toBeLessThanOrEqual(MAIL_NOTICE_DAY);
  });
  it("a notice flood cannot starve codes: at least 95 slots stay for codes", async () => {
    const { limiter } = atomicLimiter();
    const flood = await Promise.all(Array.from({ length: 1000 }, () => reserveMail("notice", limiter)));
    expect(flood.filter(Boolean).length).toBe(MAIL_NOTICE_DAY);
    const codes = await Promise.all(Array.from({ length: 300 }, () => reserveMail("code", limiter)));
    expect(codes.filter(Boolean).length).toBe(MAIL_DAY_HARD - MAIL_NOTICE_DAY);
    expect(MAIL_DAY_HARD - MAIL_NOTICE_DAY).toBeGreaterThanOrEqual(95);
  });
  it("a denied notice does not spend the shared budget", async () => {
    const { limiter, used } = atomicLimiter();
    for (let i = 0; i < MAIL_NOTICE_DAY + 50; i++) await reserveMail("notice", limiter);
    expect(used["mail-day-all"]).toBe(MAIL_NOTICE_DAY);
  });
  it("fails closed when the limiter is down or throws", async () => {
    const down = (async () => ({ ok: false, retryAfterSeconds: 30, reason: "unavailable" })) as never;
    const boom = (async () => { throw new Error("db"); }) as never;
    expect(await reserveMail("code", down)).toBe(false);
    expect(await reserveMail("notice", boom)).toBe(false);
  });
  it("the hard budget stays under Brevo's 300 a day", () => {
    expect(MAIL_DAY_HARD).toBeLessThan(300);
  });
  it("every code mail is sent with kind code and the visitor mail is reserved", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/lib/signup-code.ts", "src/lib/reset-code.ts", "src/app/actions/auth.ts"]) {
      expect(readFileSync(f, "utf8")).toContain('false, "code"');
    }
    expect(readFileSync("src/app/api/visit/route.ts", "utf8")).toContain('reserveMail("notice")');
  });
});
