import { describe, expect, it } from "vitest";
import { cleanTransferDetail, sanitizeConfig, validatePayRules, type StoreConfig } from "@/lib/pricing";

const base = sanitizeConfig({});

describe("payment method rules", () => {
  it("keeps cash by default for a new store", () => {
    expect(base.payOptions).toEqual(["cash"]);
    expect(validatePayRules(base)).toBeNull();
  });

  it("does not force cash on when the merchant switches it off, as long as one method stays", () => {
    const c = sanitizeConfig({ payOptions: ["instapay"], payDetails: { instapay: "noor@instapay", vodafone_cash: "", cash: "" } });
    expect(c.payOptions).toEqual(["instapay"]);
    expect(validatePayRules(c)).toBeNull();
  });

  it("rejects leaving no payment method on", () => {
    const c = sanitizeConfig({ payOptions: [] });
    expect(validatePayRules(c)).toBe("لازم طريقة دفع واحدة على الأقل تفضل شغالة");
  });

  it("rejects enabling a transfer method with empty or invalid details", () => {
    const noDetail: StoreConfig = { ...base, payOptions: ["cash", "instapay"] };
    expect(validatePayRules(noDetail)).toContain("إنستاباي");
    const badVodafone: StoreConfig = { ...base, payOptions: ["cash", "vodafone_cash"], payDetails: { instapay: "", vodafone_cash: "123", cash: "" } };
    expect(validatePayRules(badVodafone)).toContain("فودافون");
    const ok: StoreConfig = { ...base, payOptions: ["vodafone_cash"], payDetails: { instapay: "", vodafone_cash: "01012345678", cash: "" } };
    expect(validatePayRules(ok)).toBeNull();
  });

  it("migrates the legacy shared transfer handle into the enabled method's details", () => {
    const c = sanitizeConfig({ payOptions: ["cash", "vodafone_cash"], transferHandle: "٠١٠١٢٣٤٥٦٧٨" });
    expect(c.payDetails.vodafone_cash).toBe("01012345678");
    expect(validatePayRules(c)).toBeNull();
  });

  it("strips unsafe characters and caps length in transfer details", () => {
    expect(cleanTransferDetail('<script>alert("x")</script>@ok', "instapay")).toBe("scriptalert(x)/script@ok");
    expect(cleanTransferDetail("noor@instapay", "instapay")).toBe("noor@instapay");
    expect(cleanTransferDetail("010 123 456 789", "vodafone_cash")).toBe("01012345678");
    expect(cleanTransferDetail("x".repeat(500), "instapay")).toHaveLength(120);
  });
});
