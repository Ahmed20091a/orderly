import { describe, expect, it } from "vitest";
import { GET } from "@/app/security-txt/route";

describe("security.txt", () => {
  it("has a contact, an expiry in the future and is plain text", async () => {
    const res = GET();
    const text = await res.text();
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(text).toMatch(/^Contact: mailto:orderlyeg\.app@gmail\.com$/m);
    const exp = /^Expires: (.+)$/m.exec(text)?.[1] ?? "";
    expect(new Date(exp).getTime()).toBeGreaterThan(Date.now());
  });
});
