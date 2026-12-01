import { describe, expect, it } from "vitest";
import { isDoneSignal } from "@/lib/help";

describe("isDoneSignal", () => {
  it("matches short goodbye/thanks messages", () => {
    for (const t of ["تمام خلاص", "تمام", "خلاص", "ماشي", "شكرا", "شكراً", "متشكر", "مشكوره", "تمام ماشي", "ماشي شكرا", "thank you", "thanks", "تمام، شكرا جدا", "خلاص تمام!", "تسلم"]) {
      expect(isDoneSignal(t), t).toBe(true);
    }
  });
  it("rejects real questions and longer messages", () => {
    for (const t of ["تمام بس عندي سؤال تاني", "عايز اسأل عن الأوردر", "ماشي هبعتلك صورة المشكلة دلوقتي", "شكرا بس لسه محتاج مساعدة في الطلب", "تمام", "أ"]) {
      if (t === "تمام") continue;
      expect(isDoneSignal(t), t).toBe(false);
    }
    expect(isDoneSignal("تمام ده كلام كتير اوي ومش هينفع نخلص كده خالص من غير ما نتكلم")).toBe(false);
    expect(isDoneSignal("")).toBe(false);
  });
});
