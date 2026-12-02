import { describe, expect, it } from "vitest";
import { trackMailSent } from "@/lib/mail-budget";

type R = { ok: true; remaining: number } | { ok: false; retryAfterSeconds: number; reason: "limited" | "unavailable" };
function fake(counts: Record<string, number>, limits: Record<string, number>) {
  return async (scope: string, _id: string, limit: number) => {
    limits[scope] = limit;
    counts[scope] = (counts[scope] ?? 0) + 1;
    const r: R = counts[scope] <= limit ? { ok: true, remaining: 0 } : { ok: false, retryAfterSeconds: 1, reason: "limited" };
    return r;
  };
}
const env = { OWNER_NOTIFY_EMAIL: "owner@example.test" } as unknown as NodeJS.ProcessEnv;

describe("Brevo cap alert", () => {
  it("alerts once at 230 and once at 270, never before", async () => {
    const counts: Record<string, number> = {};
    const limits: Record<string, number> = {};
    const sent: string[] = [];
    const notify = (async (_to: string, subject: string) => {
      sent.push(subject);
      return true;
    }) as never;
    const lim = fake(counts, limits) as never;
    for (let i = 0; i < 230; i++) await trackMailSent(env, lim, notify);
    expect(sent.length).toBe(0);
    for (let i = 0; i < 5; i++) await trackMailSent(env, lim, notify);
    expect(sent.length).toBe(1);
    expect(sent[0]).toContain("230");
    for (let i = 0; i < 40; i++) await trackMailSent(env, lim, notify);
    expect(sent.length).toBe(2);
    expect(sent[1]).toContain("270");
    expect(limits["mail-sent-230"]).toBe(230);
    expect(limits["mail-sent-270"]).toBe(270);
  });
  it("never throws and sends nothing without an owner address or when the limiter is down", async () => {
    const sent: string[] = [];
    const notify = (async () => (sent.push("x"), true)) as never;
    const down = (async () => ({ ok: false, retryAfterSeconds: 30, reason: "unavailable" })) as never;
    await trackMailSent(env, down, notify);
    const limited = (async () => ({ ok: false, retryAfterSeconds: 1, reason: "limited" })) as never;
    await trackMailSent({} as NodeJS.ProcessEnv, limited, notify);
    expect(sent.length).toBe(0);
    const boom = (async () => { throw new Error("db"); }) as never;
    await expect(trackMailSent(env, boom, notify)).resolves.toBeUndefined();
  });
});
