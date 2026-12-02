import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE_OPTIONS } from "@/lib/supabase/cookie-options";

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("session cookie", () => {
  it("is HttpOnly and SameSite=Lax", () => {
    expect(SESSION_COOKIE_OPTIONS.httpOnly).toBe(true);
    expect(SESSION_COOKIE_OPTIONS.sameSite).toBe("lax");
    expect(SESSION_COOKIE_OPTIONS.path).toBe("/");
  });
  it("no browser Supabase client exists, so page scripts never need the session token", () => {
    const files = walk(join(process.cwd(), "src")).filter((f) => !f.includes("/tests/"));
    const offenders = files.filter((f) => /createBrowserClient|supabaseBrowser/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
  it("the server client and the middleware both use the shared HttpOnly options", () => {
    expect(readFileSync("src/lib/supabase/server.ts", "utf8")).toContain("SESSION_COOKIE_OPTIONS");
    expect(readFileSync("src/middleware.ts", "utf8")).toContain("SESSION_COOKIE_OPTIONS");
  });
});
