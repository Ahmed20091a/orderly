// Theme audit: visits every page in both themes and both sizes, saves screenshots, flags bright surfaces in dark mode and weak text contrast.
import { chromium } from "playwright";
const BASE = process.env.BASE || "http://localhost:3111";
const OUT = process.env.OUT || "shots/audit";
const only = process.env.ONLY || "";
import fs from "node:fs";
fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const AUDIT = () => {
  const lum = (c) => { const [r, g, bl] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const bgOf = (el) => { let e = el; let acc = [11, 18, 21]; const stack = []; while (e) { const p = parse(getComputedStyle(e).backgroundColor); if (p && p.a > 0) stack.push(p); if (p && p.a >= 1) break; e = e.parentElement; } let base = [10, 18, 21]; for (const p of stack.reverse()) base = base.map((v, i) => v * (1 - p.a) + p.c[i] * p.a); return base; };
  const dark = document.documentElement.classList.contains("dark");
  const issues = [];
  const seen = new Set();
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const label = el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.split(" ").slice(0, 3).join(".") : "");
    const bg = parse(cs.backgroundColor);
    if (dark && bg && bg.a > 0.6 && Math.min(...bg.c) > 225 && r.width > 24 && r.height > 14) {
      const k = "bright|" + label; if (!seen.has(k)) { seen.add(k); issues.push("BRIGHT " + label + " " + cs.backgroundColor); }
    }
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
    if (own) {
      const fg = parse(cs.color); if (!fg) continue;
      const base = bgOf(el);
      const f = fg.c.map((v, i) => v * fg.a + base[i] * (1 - fg.a));
      const L1 = lum(f), L2 = lum(base); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      if (ratio < 3) { const k = "low|" + label; if (!seen.has(k)) { seen.add(k); issues.push(`LOW-CONTRAST ${ratio.toFixed(2)} ${label} "${el.textContent.trim().slice(0, 24)}"`); } }
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth + 2) issues.push("HORIZONTAL-OVERFLOW " + document.documentElement.scrollWidth);
  return issues;
};
async function register(p, theme) {
  await p.goto(BASE + "/register"); await p.waitForSelector("form");
  const id = Date.now().toString(36);
  await p.locator("#storeName").fill("متجر المراجعة");
  await p.locator("#owner-first, [id$=first]").first().fill("سامي");
  await p.locator("#owner-last, [id$=last]").first().fill("منصور");
  await p.locator("#phone").fill("01012345678");
  await p.locator("#email").fill(`audit${id}@example.com`);
  await p.locator("#password").fill("Audit12345");
  await p.getByRole("button", { name: "إنشاء الحساب" }).click();
  await p.waitForURL("**/confirm-email**");
  const token = new URL(p.url()).searchParams.get("token");
  await p.goto(BASE + "/confirm-email?token=" + token); await p.waitForTimeout(800);
  await p.goto(BASE + "/login"); await p.waitForSelector("form");
  await p.getByLabel("البريد الإلكتروني").fill(`audit${id}@example.com`);
  await p.getByLabel("كلمة السر").fill("Audit12345");
  await p.getByRole("button", { name: "دخول" }).last().click();
  await p.waitForURL("**/dashboard");
}
const pub = ["/", "/login", "/register", "/account/login", "/account/register", "/confirm-email?sent=1&token=x", "/forgot-password", "/reset-password", "/admin/login", "/s/noor-store", "/track/none", "/join"];
const priv = ["/dashboard", "/dashboard/orders", "/dashboard/orders/new", "/dashboard/store", "/dashboard/offers", "/dashboard/leads", "/dashboard/profit", "/dashboard/gateways", "/dashboard/settings"];
const report = [];
for (const theme of (process.env.THEME ? [process.env.THEME] : ["dark", "light"])) for (const [size, vp, mob] of ([["desktop", { width: 1360, height: 820 }, false], ["mobile", { width: 390, height: 844 }, true]]).filter(([s]) => !process.env.SIZE || s === process.env.SIZE)) {
  const ctx = await b.newContext({ viewport: vp, isMobile: mob, locale: "ar-EG" });
  await ctx.addCookies([{ name: "orderly-theme", value: theme, url: BASE }]);
  const p = await ctx.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
  const visit = async (path, tag) => {
    if (only && !path.includes(only)) return;
    await p.goto(BASE + path, { waitUntil: "load" }); await p.waitForTimeout(1100);
    const name = (tag + path).replace(/[^a-z0-9]+/gi, "_");
    await p.screenshot({ path: `${OUT}/${theme}-${size}-${name}.png`, fullPage: true });
    const issues = await p.evaluate(AUDIT);
    report.push({ theme, size, path, status: p.url().replace(BASE, ""), issues });
  };
  for (const path of pub) await visit(path, "pub");
  try { await register(p, theme); for (const path of priv) await visit(path, "app"); } catch (e) { report.push({ theme, size, path: "REGISTER-FLOW", issues: ["FAILED " + String(e).slice(0, 160)] }); }
  if (errs.length) report.push({ theme, size, path: "console", issues: errs });
  await ctx.close();
}
await b.close();
for (const r of report) console.log(`${r.issues.length ? "ISSUES" : "ok    "} ${r.theme} ${r.size} ${r.path} -> ${r.status ?? ""}${r.issues.length ? "\n   " + r.issues.slice(0, 14).join("\n   ") : ""}`);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
