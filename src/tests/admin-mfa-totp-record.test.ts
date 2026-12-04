import { describe, expect, it, vi } from "vitest";
import { verifyThenRecord } from "@/lib/admin-mfa";

// The admin.signed_in audit row (method totp) may only follow an accepted authenticator code.
// verifyThenRecord is the one place that decides, so these checks cover the page's behaviour
// without a browser.

describe("record only an accepted authenticator sign-in", () => {
  it("records after an accepted code", async () => {
    const record = vi.fn(async () => ({ ok: true as const, data: null }));
    const result = await verifyThenRecord(async () => ({ ok: true as const, data: null }), record);
    expect(result.ok).toBe(true);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("does not record after a rejected code", async () => {
    const record = vi.fn(async () => ({ ok: true as const, data: null }));
    const result = await verifyThenRecord(async () => ({ ok: false as const, error: "الكود غير صحيح أو منتهي، جرب كود جديد" }), record);
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ error: "الكود غير صحيح أو منتهي، جرب كود جديد" });
    expect(record).not.toHaveBeenCalled();
  });

  it("a failed record does not turn an accepted code into an error", async () => {
    const result = await verifyThenRecord(async () => ({ ok: true as const, data: null }), async () => {
      throw new Error("database unavailable");
    });
    expect(result.ok).toBe(true);
  });

  it("a failed record result is not reported as a rejected code", async () => {
    const result = await verifyThenRecord(async () => ({ ok: true as const, data: null }), async () => ({ ok: false, error: "تعذر تسجيل الدخول في السجل" }));
    expect(result.ok).toBe(true);
  });
});
