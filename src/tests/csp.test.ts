import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { buildCsp } from "@/lib/csp";

const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("CSP", () => {
  const prod = buildCsp("NONCE123", false);
  const dev = buildCsp("NONCE123", true);

  it("production has no unsafe-inline and no unsafe-eval anywhere", () => {
    expect(prod).not.toContain("unsafe-inline");
    expect(prod).not.toContain("unsafe-eval");
  });

  it("production style-src is self + nonce, style attributes are blocked", () => {
    expect(prod).toContain("style-src 'self' 'nonce-NONCE123'");
    expect(prod).toContain("style-src-attr 'none'");
  });

  it("scripts need the nonce", () => {
    expect(prod).toContain("script-src 'self' 'nonce-NONCE123' 'strict-dynamic'");
  });

  it("keeps the framing, object, base and form protections", () => {
    for (const part of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "upgrade-insecure-requests"]) {
      expect(prod).toContain(part);
    }
  });

  it("the only exception is development, which needs inline styles and eval for hot reload", () => {
    expect(dev).toContain("style-src 'self' 'unsafe-inline'");
    expect(dev).toContain("'unsafe-eval'");
  });

  it("the app renders no inline style attributes (so style-src-attr 'none' is safe)", () => {
    const offenders = walk("src")
      .filter((file) => /\.(tsx|ts)$/.test(file) && !file.includes("tests") && !file.endsWith("lib/email-templates.ts"))
      .filter((file) => /\bstyle=\{\{|\bstyle="/.test(stripComments(readFileSync(file, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("no dangerouslySetInnerHTML and no inline <style> in the source", () => {
    const text = walk("src").filter((f) => /\.tsx?$/.test(f) && !f.includes("tests") && !f.endsWith("components/site/json-ld.tsx") ).map((f) => stripComments(readFileSync(f, "utf8"))).join("\n");
    expect(text).not.toMatch(/dangerouslySetInnerHTML|<style[ >]/);
  });
});
