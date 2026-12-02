import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("mail caps stay wired", () => {
  it("every owner notice bucket with an hourly cap also has a daily cap of 60", () => {
    const s = read("src/lib/owner-notify.ts");
    for (const k of ["help-notify", "payment-exception-notify", "payment-exception-deadletter"]) {
      expect(s).toContain(`"${k}", "all", 30, 60 * 60 * 1000`);
      expect(s).toContain(`"${k}-day", "all", 60, 24 * 60 * 60 * 1000`);
    }
  });
  it("the visitor notice is counted toward the Brevo daily alert and keeps its own daily cap", () => {
    const s = read("src/app/api/visit/route.ts");
    expect(s).toContain("trackMailSent()");
    expect(s).toContain('"visit-day"');
  });
});
