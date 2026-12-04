import { describe, expect, it } from "vitest";
import ts from "typescript";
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
/** The name a call goes through: `sendMail(...)`, `mailer.sendMail(...)`, or the same call
 *  with a comment or a line break before the paren — the AST hands back the callee either way. */
function calleeName(expr: ts.Expression): string {
  const node = unwrap(expr);
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return "";
}

/** Strips the wrappers that do not change what an expression is: (x), await x, x as T. */
function unwrap(expr: ts.Expression): ts.Expression {
  let node = expr;
  while (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node) || ts.isAsExpression(node)) {
    node = node.expression;
  }
  return node;
}

function parse(src: string): ts.SourceFile {
  return ts.createSourceFile("scan.ts", src, ts.ScriptTarget.Latest, true);
}

/** Every call to sendMail in the file, read by the TypeScript compiler rather than by text.
 *  The AST sees the forms a scanner misses: a comment between the name and the paren, the
 *  callee wrapped in parentheses, a call split over many lines, and arguments that are calls
 *  of their own. A spread call is returned as such, because nothing inside it can be checked. */
function sendMailCalls(src: string): { args: ts.Expression[]; spread: boolean; text: string }[] {
  const sf = parse(src);
  const calls: { args: ts.Expression[]; spread: boolean; text: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && calleeName(node.expression) === "sendMail") {
      calls.push({
        args: [...node.arguments],
        spread: node.arguments.some((arg) => ts.isSpreadElement(arg)),
        text: node.getText(sf).replace(/\s+/g, " ").slice(0, 200),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return calls;
}

/** Variables in this file that hold a codeMail(...) result. */
function codeMailNames(src: string): Set<string> {
  const sf = parse(src);
  const names = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = unwrap(node.initializer);
      if (ts.isCallExpression(init) && calleeName(init.expression) === "codeMail") names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return names;
}

const HTML_ARGUMENT = 4;
const PURPOSE_ARGUMENT = 6;

/** True when the expression is the html of a code mail: `mail.html` where mail came from
 *  codeMail(...), or codeMail(...).html written inline. */
function isCodeMailHtml(expr: ts.Expression | undefined, names: Set<string>): boolean {
  if (!expr) return false;
  const node = unwrap(expr);
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== "html") return false;
  const target = unwrap(node.expression);
  if (ts.isIdentifier(target)) return names.has(target.text);
  if (ts.isCallExpression(target)) return calleeName(target.expression) === "codeMail";
  return false;
}

function codeSendOffenders(src: string, file: string): { codeSends: number; offenders: string[] } {
  const names = codeMailNames(src);
  const offenders: string[] = [];
  let codeSends = 0;
  for (const call of sendMailCalls(src)) {
    if (call.spread) {
      // Fail closed: a call whose arguments arrive as a spread cannot be checked at all.
      offenders.push(`${file}: sendMail(...) takes spread arguments — write the call out so its kind and html can be checked`);
      continue;
    }
    const purpose = call.args[PURPOSE_ARGUMENT];
    if (!purpose || !ts.isStringLiteral(unwrap(purpose)) || (unwrap(purpose) as ts.StringLiteral).text !== "code") continue;
    codeSends += 1;
    if (!isCodeMailHtml(call.args[HTML_ARGUMENT], names)) offenders.push(`${file}: ${call.text}`);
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

  it("the guard reads the forms a text scanner misses", () => {
    // A comment between the name and the paren used to hide the call from the scanner.
    const commented = `
      async function probe() {
        const mail = codeMail(code, "reset");
        await sendMail/* the comment that used to hide this call */(to, mail.subject, mail.text, process.env, other.html, false, "code");
      }
    `;
    const a = codeSendOffenders(commented, "commented.ts");
    expect(a.codeSends, "a commented callee is still a sendMail call").toBe(1);
    expect(a.offenders.length, "its wrong html must be reported").toBe(1);

    // The callee wrapped in parentheses.
    const wrapped = `
      async function probe() {
        const mail = codeMail(code, "signup");
        await (sendMail)(to, mail.subject, mail.text, process.env, other.html, false, "code");
      }
    `;
    expect(codeSendOffenders(wrapped, "wrapped.ts").offenders.length).toBe(1);

    // One call spread over many lines, with a nested call inside an argument.
    const multiline = `
      async function probe() {
      const mail = codeMail(code, "admin");
      await sendMail(
        pickRecipient(list.filter((row) => row.active)),
        mail.subject,
        mail.text,
        process.env,
        mail.html,
        false,
        "code",
      );
      }
    `;
    expect(codeSendOffenders(multiline, "multiline.ts")).toEqual({ codeSends: 1, offenders: [] });

    // codeMail(...).html written inline, with no variable in between.
    const inline = `
      async function probe() {
        await sendMail(to, s, t, process.env, codeMail(code, "reset").html, false, "code");
      }
    `;
    expect(codeSendOffenders(inline, "inline.ts")).toEqual({ codeSends: 1, offenders: [] });

    // A spread call cannot be checked, so it is reported instead of being skipped.
    const spread = `
      async function probe() {
        await sendMail(...args);
      }
    `;
    const sp = codeSendOffenders(spread, "spread.ts");
    expect(sp.offenders.length).toBe(1);
    expect(sp.offenders[0]).toContain("spread arguments");

    // A notice mail is not a code mail and stays out of the count.
    const notice = `
      async function probe() {
        const mail = noticeMail("ملخص", "نص");
        await sendMail(to, mail.subject, mail.text, process.env, mail.html, false, "notice");
      }
    `;
    expect(codeSendOffenders(notice, "notice.ts")).toEqual({ codeSends: 0, offenders: [] });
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
