import { describe, expect, it, vi } from "vitest";
import { logServerError } from "@/lib/server-log";

describe("logServerError", () => {
  it("redacts secret-looking material and still truncates", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      logServerError(
        "scope",
        new Error(`gateway failed: Bearer abc123def456 token=sk_live_999888777 password: hunter2 sig=${"x".repeat(64)}`),
      );
      expect(spy).toHaveBeenCalledTimes(1);
      const line = String(spy.mock.calls[0][0]);
      expect(line.startsWith("scope: ")).toBe(true);
      expect(line).not.toContain("abc123def456");
      expect(line).not.toContain("sk_live_999888777");
      expect(line).not.toContain("hunter2");
      expect(line).not.toContain("x".repeat(64));
      expect(line).toContain("[redacted]");
      expect(line.length).toBeLessThanOrEqual("scope: ".length + 200);
    } finally {
      spy.mockRestore();
    }
  });

  it("redacts JSON-quoted keys and JWTs", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // Assembled from parts so the repo secrets scanner sees no literal token.
      const jwt = [
        "eyJhbGciOiJIUzI1NiJ9",
        "eyJzdWIiOiIxMjM0In0",
        "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQssw5c",
      ].join(".");
      logServerError("scope", new Error(`payload {"token":"abc123"} failed; jwt ${jwt}`));
      const line = String(spy.mock.calls[0][0]);
      expect(line).not.toContain("abc123");
      expect(line).not.toContain("eyJhbGciOiJIUzI1NiJ9");
      expect(line).not.toContain("SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQssw5c");
      expect(line).toContain("[redacted]");
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps ordinary messages intact", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      logServerError("scope", new Error("connection refused by upstream host"));
      expect(String(spy.mock.calls[0][0])).toBe("scope: connection refused by upstream host");
    } finally {
      spy.mockRestore();
    }
  });
});
