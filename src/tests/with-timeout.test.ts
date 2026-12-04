import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTION_TIMEOUT_MS, withTimeout } from "@/lib/with-timeout";

describe("withTimeout", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("resolves and leaves no timer behind", async () => {
    await expect(withTimeout(Promise.resolve(7))).resolves.toBe(7);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects and leaves no timer behind", async () => {
    await expect(withTimeout(Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects a stalled call after the bound", async () => {
    const p = withTimeout(new Promise<number>(() => {}));
    const assertion = expect(p).rejects.toThrow("marketplace_request_timeout");
    await vi.advanceTimersByTimeAsync(ACTION_TIMEOUT_MS);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });
});
