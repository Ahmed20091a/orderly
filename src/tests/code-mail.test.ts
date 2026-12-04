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

import { readdirSync, readFileSync } from "node:fs";
import { buildMessage, messageIdDomain, outgoingSubject } from "@/lib/mailer";
import { noticeMail } from "@/lib/email-templates";
import { SPAM_HINT } from "@/lib/spam-hint";
import { DEFAULT_MAIL_DOMAIN } from "@/lib/mail-defaults";

// Dependencies and build output can sit at any depth, so those are skipped by name.
const SKIP_NAMES = new Set(["node_modules", "dist", "build", "coverage"]);
// Test trees are skipped by path, not by name: a future folder called "tests" or "fixtures" outside these
// paths is production code and must be scanned.
const SKIP_PATHS = new Set(["src/tests"]);

/** Every .ts/.tsx/.js/.jsx/.mjs file under root, skipping dependencies, build output and the real test roots. */
function collectSourceFiles(root: string, out: string[] = []): string[] {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = root === "." ? entry.name : `${root}/${entry.name}`;
    if (entry.name.startsWith(".") || SKIP_NAMES.has(entry.name) || SKIP_PATHS.has(full)) continue;
    if (entry.isDirectory()) collectSourceFiles(full, out);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * Every argument list of `name(` in src, parsed by walking the text with a paren/bracket/brace depth counter and
 * skipping over string literals. A regex that stops at the first ")" breaks on a nested call such as
 * sendMail(getRecipient(), ..., "code"), which is exactly the case the guard has to see.
 */
function callArguments(src: string, name: string): string[][] {
  const calls: string[][] = [];
  const re = new RegExp(`\\b${name}\\s*\\(`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    // A declaration ("export async function sendMail(") is not a call.
    if (/function\s+$/.test(src.slice(Math.max(0, m.index - 20), m.index))) continue;
    let i = re.lastIndex;
    let depth = 1;
    let quote: string | null = null;
    let start = i;
    const args: string[] = [];
    for (; i < src.length; i += 1) {
      const ch = src[i];
      if (quote) {
        if (ch === "\\") i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
      else if (ch === ")" || ch === "]" || ch === "}") {
        depth -= 1;
        if (depth === 0) {
          args.push(src.slice(start, i).trim());
          break;
        }
      } else if (ch === "," && depth === 1) {
        args.push(src.slice(start, i).trim());
        start = i + 1;
      }
    }
    calls.push(args);
    re.lastIndex = i + 1;
  }
  return calls;
}

/** Calls in one file that send with kind "code" but do not pass the html built by codeMail(). */
function codeSendOffenders(src: string, file: string): { codeSends: number; offenders: string[] } {
  const names = [...src.matchAll(/const\s+(\w+)\s*=\s*(?:await\s+)?codeMail\(/g)].map((m) => m[1]);
  const offenders: string[] = [];
  let codeSends = 0;
  for (const args of callArguments(src, "sendMail")) {
    if (!args.some((a) => a === '"code"')) continue;
    codeSends += 1;
    const usesCodeHtml = args.some((a) => names.some((n) => a === `${n}.html`));
    if (!usesCodeHtml) offenders.push(`${file}: sendMail(${args.join(", ").slice(0, 160)})`);
  }
  return { codeSends, offenders };
}

describe("code mails carry no remote image and no link", () => {
  for (const purpose of ["signup", "admin", "reset"] as const) {
    it(`${purpose}: no <a>, no <img>, no http(s) URL in html or text`, () => {
      const m = codeMail("816627", purpose);
      expect(m.html).not.toMatch(/<a\s|<img\s/i);
      expect(m.html).not.toMatch(/https?:\/\//i);
      expect(m.text).not.toMatch(/https?:\/\//i);
      expect(m.html).toContain(">Orderly</span>");
    });
  }
  it("notice mails keep their logo (unchanged)", () => {
    expect(noticeMail("x", [["a", "b"]]).html).toContain("email-logo.png");
  });
});

describe("Message-ID follows the sender domain", () => {
  it("uses the From domain", () => {
    expect(messageIdDomain("Orderly <noreply@12961246.brevosend.com>")).toBe("12961246.brevosend.com");
    const raw = buildMessage("Orderly <noreply@12961246.brevosend.com>", "a@b.co", "s", "t");
    expect(raw).toMatch(/Message-ID: <[0-9a-f-]+@12961246\.brevosend\.com>/);
  });
  it("falls back for a broken From", () => {
    expect(messageIdDomain("nonsense")).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("rejects a domain with an empty label (consecutive dots)", () => {
    expect(messageIdDomain("a@b..com")).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("rejects a label that starts with a hyphen", () => {
    expect(messageIdDomain("a@-b.com")).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("rejects a label that ends with a hyphen", () => {
    expect(messageIdDomain("a@b-.com")).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("rejects more than one @", () => {
    expect(messageIdDomain("a@b@c.com")).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("rejects a missing domain", () => {
    expect(messageIdDomain("user@")).toBe(DEFAULT_MAIL_DOMAIN);
    expect(messageIdDomain("user")).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("rejects a domain longer than DNS allows", () => {
    expect(messageIdDomain(`x@${"a".repeat(250)}.com`)).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("accepts a valid domain with digits and hyphens", () => {
    expect(messageIdDomain("Orderly <no-reply@mail-2.example.co.uk>")).toBe("mail-2.example.co.uk");
  });
  it("a trailing-dot domain falls back on purpose, not by accident", () => {
    // "mail.example.com." is a legal root-anchored DNS name but never a mail domain, so it is refused.
    expect(messageIdDomain("a@mail.example.com.")).toBe(DEFAULT_MAIL_DOMAIN);
  });
  it("falls back for a public mailbox sender instead of claiming its domain", () => {
    expect(messageIdDomain("Orderly <orderlyeg.app@gmail.com>")).toBe(DEFAULT_MAIL_DOMAIN);
    expect(messageIdDomain("a@yahoo.com")).toBe(DEFAULT_MAIL_DOMAIN);
    expect(messageIdDomain("a@outlook.com")).toBe(DEFAULT_MAIL_DOMAIN);
  });
});

describe("one spam hint on every code page", () => {
  it("mentions Spam, Promotions and not-spam", () => {
    expect(SPAM_HINT).toContain("Spam");
    expect(SPAM_HINT).toContain("Promotions");
    expect(SPAM_HINT).toContain("مش سبام");
  });
  for (const f of ["src/components/site/code-step.tsx", "src/app/forgot-password/page.tsx", "src/app/admin/mfa/page.tsx"]) {
    it(`${f} uses it`, () => {
      expect(readFileSync(f, "utf8")).toContain("SPAM_HINT");
    });
  }
});

describe("code mails keep their subject; other mails keep the time suffix", () => {
  const at = new Date("2026-12-04T03:00:00Z");
  it("code: exact subject, no suffix", () => {
    expect(outgoingSubject("816627 هو كود تفعيل حسابك في Orderly", "code", at)).toBe("816627 هو كود تفعيل حسابك في Orderly");
  });
  it("notice: suffix with Cairo time", () => {
    expect(outgoingSubject("ملخص", "notice", at)).toBe("ملخص · 05:00:00");
  });
  it("a subject with a line break is flattened for both", () => {
    expect(outgoingSubject("a\r\nb", "code", at)).toBe("a b");
  });
  it("every file that builds a code mail sends it with kind code", () => {
    for (const f of ["src/app/actions/auth.ts", "src/lib/reset-code.ts", "src/lib/signup-code.ts"]) {
      const src = readFileSync(f, "utf8");
      const lines = src.split("\n");
      lines.forEach((line, i) => {
        if (/codeMail\(/.test(line)) {
          const window = lines.slice(i, i + 4).join("\n");
          expect(window, `${f}:${i + 1}`).toMatch(/sendMail\([^\n]*"code"\)/);
        }
      });
    }
  });
  it("every sendMail that says kind code uses the codeMail html (reverse guard)", () => {
    const offenders: string[] = [];
    let codeSends = 0;
    for (const f of collectSourceFiles(".")) {
      // mailer.ts declares sendMail; the parser skips declarations, but the file is excluded to keep it obvious.
      if (f.endsWith("src/lib/mailer.ts")) continue;
      const r = codeSendOffenders(readFileSync(f, "utf8"), f);
      codeSends += r.codeSends;
      offenders.push(...r.offenders);
    }
    expect(codeSends).toBe(3);
    expect(offenders).toEqual([]);
  });

  it("the reverse guard reads nested arguments and fails a deliberately wrong code-mail call", () => {
    // Balanced parsing: the recipient is a call of its own, and the guard still reaches the "code" argument.
    const good = `
      const mail = codeMail(code, "reset");
      await sendMail(getRecipient(), mail.subject, mail.text, process.env, mail.html, false, "code");
    `;
    expect(codeSendOffenders(good, "good.ts")).toEqual({ codeSends: 1, offenders: [] });

    // The same shape with the wrong html must be reported, not skipped.
    const bad = `
      const mail = codeMail(code, "reset");
      await sendMail(getRecipient(), mail.subject, mail.text, process.env, other.html, false, "code");
    `;
    const r = codeSendOffenders(bad, "bad.ts");
    expect(r.codeSends).toBe(1);
    expect(r.offenders.length).toBe(1);
    expect(r.offenders[0]).toContain("bad.ts: sendMail(");
    // Printed so the raw run shows the guard actually catching the bad call, not just a passing assertion.
    console.log("guard caught the deliberately wrong call:", r.offenders[0]);

    // A plain-text code mail with no html at all is reported too.
    const noHtml = `
      const mail = codeMail(code, "signup");
      await sendMail(email, mail.subject, mail.text, process.env, undefined, false, "code");
    `;
    expect(codeSendOffenders(noHtml, "nohtml.ts").offenders.length).toBe(1);
  });

  it("noticeMail still calls layout with three arguments, so its logo path is untouched", () => {
    const src = readFileSync("src/lib/email-templates.ts", "utf8");
    const notice = src.slice(src.indexOf("export function noticeMail"));
    expect(notice).toContain('layout(subject, inner, esc(note ?? "رسالة تلقائية من Orderly."))');
    expect(notice).not.toContain("plain: true");
  });

  it("only these three files build code mails, scanning the whole tree", () => {
    const scanned = collectSourceFiles(".");
    expect(scanned.length).toBeGreaterThan(50);
    const hits = scanned.filter((f) => /codeMail\(/.test(readFileSync(f, "utf8")) && !f.endsWith("email-templates.ts"));
    expect(hits.sort()).toEqual(["src/app/actions/auth.ts", "src/lib/reset-code.ts", "src/lib/signup-code.ts"]);
  });
});
