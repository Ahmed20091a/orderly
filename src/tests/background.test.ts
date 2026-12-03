import { describe, expect, it, vi } from "vitest";
import { background } from "@/lib/background";

describe("background", () => {
  it("runs the task outside a request scope and never throws into the caller", async () => {
    const task = vi.fn(async () => {
      throw new Error("mail server down");
    });
    expect(() => background(task)).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
    expect(task).toHaveBeenCalledTimes(1);
  });
  it("a task that succeeds is run once", async () => {
    const task = vi.fn(async () => "ok");
    background(task);
    await new Promise((r) => setTimeout(r, 10));
    expect(task).toHaveBeenCalledTimes(1);
  });
});
