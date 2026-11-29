// Real-browser run against a production build (`next start`) in demo mode.
// Not a Supabase run: real Supabase E2E is PENDING (needs external project).
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import fs from "node:fs";

const PORT = 3111, BASE = `http://localhost:${PORT}`;
const server = spawn("npx", ["next", "start", "-p", String(PORT)], { env: { ...process.env, NEXT_PUBLIC_DEMO_MODE: "true", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "" }, stdio: "ignore" });
const results = []; const violations = []; const consoleErrors = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${detail}`); };
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
async function session(mobile) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, locale: "ar-EG" } : { viewport: { width: 1360, height: 860 }, locale: "ar-EG" });
  await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => (window.__v = (window.__v || []).concat(`${e.violatedDirective} ${e.blockedURI}`))));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  return page;
}
const flush = async (p) => { const v = await p.evaluate(() => window.__v || []).catch(() => []); violations.push(...v); };
const shot = async (p, n) => { await flush(p); await p.screenshot({ path: `shots/${n}.png`, fullPage: false }); };
try {
  const r = await fetch(BASE + "/");
  const csp = r.headers.get("content-security-policy") || "";
  fs.writeFileSync("reports/csp-header.txt", csp.replace(/nonce-[A-Za-z0-9+/=_-]+/g, "nonce-<per-request>") + "\n");
  check("CSP header present in production", csp.length > 0);
  const styleSrc = (csp.match(/style-src [^;]*/) || [""])[0];
  check("style-src has no 'unsafe-inline'", !/unsafe-inline/.test(styleSrc), styleSrc.replace(/nonce-\S+/, "nonce-…"));
  check("no 'unsafe-eval' in production CSP", !/unsafe-eval/.test(csp));
  const p = await session(false);
  await p.goto(BASE + "/"); await shot(p, "01-landing-desktop");
  check("landing renders RTL Arabic", (await p.getAttribute("html", "dir")) === "rtl");
  await p.goto(BASE + "/register"); await shot(p, "02-register");
  await p.goto(BASE + "/login");
  await p.fill('input[type="email"]', "demo@orderly.app"); await p.fill('input[type="password"]', "demo1234");
  await p.click('button[type="submit"]'); await p.waitForURL(/dashboard/, { timeout: 15000 }).catch(() => {});
  check("seller login reaches dashboard", /dashboard/.test(p.url()), p.url());
  await shot(p, "03-dashboard");
  await p.goto(BASE + "/dashboard/orders"); await shot(p, "04-orders");
  const link = p.locator('a[href^="/dashboard/orders/"]:not([href$="/new"])').first();
  const href = await link.getAttribute("href").catch(() => null);
  check("orders list has an order", !!href, href || "");
  if (href) {
    await p.goto(BASE + href); await shot(p, "05-order-detail");
    const track = await p.locator('a[href^="/track/"]').first().getAttribute("href").catch(() => null);
    check("order has a tracking link", !!track, track || "");
    if (track) {
      const id = track.split("/track/")[1];
      check("tracking token is 48 hex chars (192 bit)", /^[a-f0-9]{48}$/.test(id), `${id.length} chars`);
      await p.goto(BASE + track); await shot(p, "06-tracking");
      const txt = await p.locator("body").innerText();
      const beforeTotal = txt.split("الإجمالي")[0];
      check("tracking page shows no per-item price (currency only in the total)", !/ج\.م|EGP/.test(beforeTotal) && /ج\.م|EGP/.test(txt));
      console.log("TRACK TEXT:", txt.replace(/\s+/g, " ").slice(0, 400));
      await p.goto(BASE + "/track/" + "a".repeat(47)); await p.waitForTimeout(800);
      const badTxt = (await p.locator("body").innerText()).replace(/\s+/g, " ");
      console.log("BAD TEXT:", badTxt.slice(0, 200));
      await shot(p, "06b-tracking-invalid");
      check("short/invalid token shows not-found page without order data", !/ج\.م|EGP|\d+\s*×/.test(badTxt) && badTxt.length < 600, badTxt.slice(0, 80));
    }
  }
  await p.goto(BASE + "/dashboard/settings"); await shot(p, "07-settings");
  const m = await session(true);
  await m.goto(BASE + "/"); await shot(m, "08-landing-mobile");
  await m.goto(BASE + "/login"); await shot(m, "09-login-mobile");
  const a = await session(false);
  await a.goto(BASE + "/admin/login"); await shot(a, "10-admin-login");
  await a.fill('input[type="email"]', "admin@orderly.app"); await a.fill('input[type="password"]', "admin1234");
  await a.click('button[type="submit"]'); await a.waitForTimeout(2500);
  await shot(a, "11-admin-after-login");
  await a.goto(BASE + "/admin"); await a.waitForTimeout(800); await shot(a, "12-admin-panel");
  await a.goto(BASE + "/admin/audit"); await a.waitForTimeout(500); await shot(a, "13-admin-audit");
  // round 3: free plan limit range in the admin form (Zod + input), audit log content
  await a.goto(BASE + "/admin/settings"); await a.waitForTimeout(800);
  const lim = a.locator("#freePlanMonthlyOrders");
  check("admin limit input carries min=1 max=10000", (await lim.getAttribute("min")) === "1" && (await lim.getAttribute("max")) === "10000");
  await lim.fill("10001"); await a.click('button[type="submit"]'); await a.waitForTimeout(500);
  const errTxt = await a.locator("body").innerText();
  check("limit 10001 is refused by the form with an Arabic error", /الحد الأقصى 10000/.test(errTxt));
  await shot(a, "14-admin-limit-refused");
  await lim.fill("10000"); await a.click('button[type="submit"]'); await a.waitForTimeout(800);
  check("limit 10000 is accepted", /تم حفظ إعدادات المنصة/.test(await a.locator("body").innerText()));
  await lim.fill("50"); await a.click('button[type="submit"]'); await a.waitForTimeout(600);
  await a.goto(BASE + "/admin/audit"); await a.waitForTimeout(600);
  const auditTxt = await a.locator("body").innerText();
  check("audit page shows no phone number or free text details", !/20100\d{7}|201000000000/.test(auditTxt));
  await shot(a, "15-admin-audit-after");
  // round 3: order total limit and exact total in the seller order form
  await p.goto(BASE + "/dashboard/orders/new"); await p.waitForTimeout(1500); console.log("ERRS", consoleErrors.slice(-3)); console.log("NEWPAGE", p.url(), (await p.locator("body").innerText()).replace(/\s+/g," ").slice(0,200)); await shot(p, "15b-new-order-page");
  await p.fill('input[id="customerName"]', "عميل اختبار"); await p.fill('input[id="customerPhone"]', "01012345678");
  await p.fill('input[id="items.0.name"]', "صنف"); await p.fill('input[id="items.0.quantity"]', "3"); await p.fill('input[id="items.0.price"]', "0.1");
  await p.waitForTimeout(300);
  check("form total for 3 x 0.1 is exactly 0.3", /الإجمالي: 0\.3 /.test(await p.locator("body").innerText()));
  await p.fill('input[id="items.0.quantity"]', "9999"); await p.fill('input[id="items.0.price"]', "1000000");
  await p.click('button[type="submit"]'); await p.waitForTimeout(700);
  await shot(p, "16-order-total-too-large");
  check("over-limit order is refused and the page stays on the form", /new/.test(p.url()) && /إجمالي الطلب كبير جدًا/.test(await p.locator("body").innerText()));
  await p.fill('input[id="items.0.quantity"]', "2"); await p.fill('input[id="items.0.price"]', "12.5");
  await p.click('button[type="submit"]'); await p.waitForURL(/dashboard\/orders\/(?!new)/, { timeout: 8000 }).catch(() => {});
  check("valid order is created and opens its page", /dashboard\/orders\/[^/]+$/.test(p.url()) && !/new$/.test(p.url()), p.url());
  // round 5: public store, customer account, seller review
  const body = async () => (await p.locator("body").innerText()).replace(/\s+/g, " ");
  await p.goto(BASE + "/dashboard/store"); await p.waitForTimeout(1200); await shot(p, "17-seller-store-settings");
  check("seller store page shows the slug and products", (await p.inputValue("#slug")) === "noor-store" && /طقم أكواب/.test(await body()));
  await p.fill("#pname", "منتج جديد"); await p.fill("#pprice", "99.5"); await p.click('button:has-text("إضافة")'); await p.waitForTimeout(500);
  check("seller can add a product", /منتج جديد/.test(await body()));
  await p.fill("#slug", "admin"); await p.click('button:has-text("حفظ")'); await p.waitForTimeout(400);
  check("reserved store slug is refused", /محجوز|غير صالح/.test(await body()));
  await p.goto(BASE + "/s/nope-store"); await p.waitForTimeout(800);
  check("unknown store shows a neutral not-available page", /المتجر غير متاح/.test(await body()));
  await p.goto(BASE + "/s/noor-store"); await p.waitForTimeout(1000); await shot(p, "18-public-store");
  check("public store lists active products and no seller email", /منتج جديد|طقم أكواب/.test(await body()) && !/demo@orderly/.test(await body()));
  await p.locator('button[aria-label="زيادة"]').first().click(); await p.locator('button[aria-label="زيادة"]').first().click();
  await p.click('button[type="submit"]'); await p.waitForTimeout(400);
  check("empty customer details are refused client-side", /الاسم مطلوب|الاسم/.test(await body()) && !/وصل طلبك/.test(await body()));
  await p.fill("#cname", "عميل المتجر"); await p.fill("#cphone", "01234567890"); await p.fill("#caddr", "الزقازيق شارع الجلاء");
  await shot(p, "19-public-store-filled");
  await p.click('button[type="submit"]'); await p.waitForTimeout(800); await shot(p, "20-order-sent");
  check("storefront order is submitted", /وصل طلبك للمتجر/.test(await body()));
  await p.goto(BASE + "/account/register"); await p.fill("#name", "سارة"); await p.fill("#phone", "01099990000"); await p.fill("#email", "cust@example.com"); await p.fill("#password", "abc12345");
  await p.click('button[type="submit"]'); await p.waitForURL(/account\/orders/, { timeout: 8000 }).catch(() => {});
  check("customer signs up and lands on their orders", /account\/orders/.test(p.url()), p.url());
  await p.goto(BASE + "/s/noor-store"); await p.waitForTimeout(800);
  await p.locator('button[aria-label="زيادة"]').first().click();
  await p.fill("#cname", "سارة"); await p.fill("#cphone", "01099990000"); await p.fill("#caddr", "القاهرة مدينة نصر");
  await p.click('button[type="submit"]'); await p.waitForTimeout(800);
  await p.goto(BASE + "/account/orders"); await p.waitForTimeout(1000); await shot(p, "21-customer-orders-pending");
  check("customer sees the order as waiting for the store", /بانتظار موافقة المتجر/.test(await body()));
  check("customer orders page shows no phone or address", !/01099990000|مدينة نصر/.test(await body()));
  await p.goto(BASE + "/dashboard"); await p.waitForTimeout(800);
  check("a customer is sent away from the seller dashboard", /account\/orders/.test(p.url()), p.url());
  await p.goto(BASE + "/login"); await p.fill('input[type="email"]', "demo@orderly.app"); await p.fill('input[type="password"]', "demo1234");
  await p.click('button[type="submit"]'); await p.waitForURL(/dashboard/, { timeout: 8000 }).catch(() => {});
  await p.goto(BASE + "/dashboard/orders"); await p.waitForTimeout(1000); await shot(p, "22-seller-pending-review");
  const pendingBefore = await p.locator('button:has-text("قبول")').count();
  check("seller sees storefront orders waiting for review", pendingBefore >= 2, String(pendingBefore));
  await p.locator('button:has-text("قبول")').first().click(); await p.waitForTimeout(800);
  const pendingAfter = await p.locator('button:has-text("قبول")').count();
  check("accepting an order removes it from the pending list", pendingAfter === pendingBefore - 1, `${pendingBefore} -> ${pendingAfter}`);
  await p.locator('button:has-text("رفض")').first().click(); await p.waitForTimeout(800); await shot(p, "23-seller-after-review");
  check("rejecting an order removes it from the pending list", (await p.locator('button:has-text("قبول")').count()) === pendingAfter - 1);
  await p.goto(BASE + "/account/orders"); await p.waitForTimeout(800);
  check("a seller is not allowed on the customer page", /account\/login/.test(p.url()), p.url());
  await p.goto(BASE + "/account/login"); await p.fill("#email", "cust@example.com"); await p.fill("#password", "abc12345");
  await p.click('button[type="submit"]'); await p.waitForURL(/account\/orders/, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(800); await shot(p, "24-customer-orders-after");
  check("customer login shows the order after the seller decision", /account\/orders/.test(p.url()) && !/بانتظار موافقة المتجر/.test(await body()), (await body()).slice(0, 120));
  const wrong = await session(false);
  await wrong.goto(BASE + "/account/login"); await wrong.fill("#email", "nobody@example.com"); await wrong.fill("#password", "whatever123"); await wrong.click('button[type="submit"]'); await wrong.waitForTimeout(600);
  check("unknown customer sign-in stays on the login page", /account\/login/.test(wrong.url()));
  await flush(wrong);
  const anon = await session(false);
  await anon.goto(BASE + "/admin"); await anon.waitForTimeout(800);
  check("anonymous visitor cannot stay on /admin", /login|bootstrap/.test(anon.url()), anon.url());
  await flush(anon);
  for (const pg of [p, m, a]) await flush(pg);
  check("zero CSP violations in the browser", violations.length === 0, violations.slice(0, 3).join(" | "));
  const csperr = consoleErrors.filter((e) => /content security policy|refused to/i.test(e));
  check("zero CSP console errors", csperr.length === 0, csperr.slice(0, 2).join(" | "));
  if (consoleErrors.length) console.log("other console errors:", consoleErrors.slice(0, 5));
} catch (err) { check("e2e script completed without exception", false, String(err).split("\n").slice(0,3).join(" ")); } finally {
  await browser.close(); server.kill();
  const failed = results.filter((x) => !x.ok).length;
  fs.writeFileSync("reports/e2e-demo.json", JSON.stringify({ suite: "e2e-demo-mode", total: results.length, failed, results, consoleErrors: consoleErrors.slice(0, 20), violations }, null, 2));
  console.log(`[e2e-demo] ${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
