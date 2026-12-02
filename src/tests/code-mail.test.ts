import { describe, expect, it } from "vitest";
import { codeMail } from "@/lib/email-templates";

describe("verification code mails put the code first", () => {
  for (const purpose of ["signup", "admin", "reset"] as const) {
    it(`${purpose}: subject, preview line and text start with the code`, () => {
      const m = codeMail("816627", purpose);
      expect(m.subject.startsWith("816627 ")).toBe(true);
      expect(m.text.startsWith("816627 ")).toBe(true);
      const pre = m.html.match(/opacity:0;color:#0a1215;">([^<]*)<\/div>/)?.[1] ?? "";
      expect(pre.startsWith("816627 ")).toBe(true);
    });
  }
});
