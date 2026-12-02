import { describe, expect, it } from "vitest";
import { HELP_TOPICS, cleanHelpBody, cleanHelpName, cleanHelpPhone, isClaim, isHelpTopic } from "@/lib/help";

describe("help topics", () => {
  it("accepts every listed topic and rejects anything else", () => {
    for (const t of HELP_TOPICS) expect(isHelpTopic(t)).toBe(true);
    expect(isHelpTopic("موضوع مش موجود")).toBe(false);
    expect(isHelpTopic("")).toBe(false);
    expect(isHelpTopic(null)).toBe(false);
    expect(isHelpTopic(42)).toBe(false);
  });
});

describe("cleanHelpName", () => {
  it("trims and accepts 2-80 characters", () => {
    expect(cleanHelpName("  أحمد عيد  ")).toBe("أحمد عيد");
    expect(cleanHelpName("ab")).toBe("ab");
    expect(cleanHelpName("a".repeat(80))).toBe("a".repeat(80));
  });
  it("rejects too short, too long and non-strings", () => {
    expect(cleanHelpName("a")).toBeNull();
    expect(cleanHelpName("   ")).toBeNull();
    expect(cleanHelpName("a".repeat(81))).toBeNull();
    expect(cleanHelpName(null)).toBeNull();
    expect(cleanHelpName(123)).toBeNull();
  });
  it("collapses line breaks and tabs into spaces", () => {
    expect(cleanHelpName("أحمد\nمحمد\tعلي")).toBe("أحمد محمد علي");
  });
});

describe("cleanHelpPhone", () => {
  it("strips spaces and dashes, keeps digits and a plus", () => {
    expect(cleanHelpPhone("0106 354 9968")).toBe("01063549968");
    expect(cleanHelpPhone("+20 106-354-9968")).toBe("+201063549968");
  });
  it("enforces 8-20 characters", () => {
    expect(cleanHelpPhone("1234567")).toBeNull();
    expect(cleanHelpPhone("1".repeat(8))).toBe("1".repeat(8));
    expect(cleanHelpPhone("1".repeat(20))).toBe("1".repeat(20));
    expect(cleanHelpPhone("1".repeat(21))).toBeNull();
  });
  it("rejects non-strings and empty results", () => {
    expect(cleanHelpPhone(null)).toBeNull();
    expect(cleanHelpPhone("abc")).toBeNull();
  });
});

describe("cleanHelpBody", () => {
  it("trims and accepts up to the limit", () => {
    expect(cleanHelpBody("  مشكلة في الطلب  ")).toBe("مشكلة في الطلب");
    expect(cleanHelpBody("a".repeat(2000))).toBe("a".repeat(2000));
  });
  it("rejects empty and over-limit bodies", () => {
    expect(cleanHelpBody("")).toBeNull();
    expect(cleanHelpBody("   ")).toBeNull();
    expect(cleanHelpBody("a".repeat(2001))).toBeNull();
    expect(cleanHelpBody(undefined)).toBeNull();
  });
  it("respects a custom limit", () => {
    expect(cleanHelpBody("abcdef", 3)).toBeNull();
    expect(cleanHelpBody("abc", 3)).toBe("abc");
  });
});

describe("isClaim", () => {
  it("accepts 64 lowercase hex characters only", () => {
    expect(isClaim("a".repeat(64))).toBe(true);
    expect(isClaim("0123456789abcdef".repeat(4))).toBe(true);
    expect(isClaim("a".repeat(63))).toBe(false);
    expect(isClaim("a".repeat(65))).toBe(false);
    expect(isClaim("A".repeat(64))).toBe(false);
    expect(isClaim("g".repeat(64))).toBe(false);
    expect(isClaim("")).toBe(false);
    expect(isClaim(null)).toBe(false);
  });
});

import { cleanHelpName as cleanName2 } from "@/lib/help";
describe("help name markup", () => {
  it("strips angle brackets and rejects names that are only markup", () => {
    expect(cleanName2('<img src=x onerror="a">')).toBe('img src=x onerror="a"');
    expect(cleanName2("<>")).toBeNull();
    expect(cleanName2("أحمد <b>")).toBe("أحمد b");
  });
});
