import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/components/site/help-widget.tsx", "utf8");

describe("help widget dismiss (owner spec 2 Dec 2026)", () => {
  it("after End, X and outside tap wipe the local conversations", () => {
    expect(src).toContain("closed ? clearAllLocal() : setOpen(false)");
    expect(src).toContain("if (closedRef.current) clearAllRef.current();");
    expect(src).toContain('removeItem(ACTIVE_KEY)');
    expect(src).toContain('removeItem(LIST_KEY)');
  });
  it("has no new-conversation control", () => {
    expect(src).not.toContain("محادثة جديدة");
    expect(src).not.toContain("ابدأ محادثة");
    expect(src).not.toContain("startNew");
  });
  it("never calls the server on dismiss", () => {
    const a = src.indexOf("function clearAllLocal");
    const b = src.indexOf("clearAllRef.current = clearAllLocal");
    expect(src.slice(a, b)).not.toContain("fetch(");
  });
});
