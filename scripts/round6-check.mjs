import { chromium } from "playwright";
const BASE = process.env.BASE || "http://localhost:3111";
const OUT = process.env.OUT || "/downloads";
const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const results = [];
const ok = (name, cond, extra = "") => { results.push([cond ? "PASS" : "FAIL", name, extra]); console.log(cond ? "PASS" : "FAIL", "|", name); };
const errors = [];
async function page(theme, width = 1280, height = 800) {
  const ctx = await b.newContext({ viewport: { width, height }, locale: "ar-EG" });
  if (theme === "dark") await ctx.addCookies([{ name: "orderly-theme", value: "dark", url: BASE }]);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return p;
}
// login screenshots
for (const theme of ["light", "dark"]) {
  const p = await page(theme);
  await p.goto(BASE + "/login"); await p.waitForSelector("form");
  ok(`login ${theme}: html class`, (await p.evaluate(() => document.documentElement.classList.contains("dark"))) === (theme === "dark"));
  await p.screenshot({ path: `${OUT}/orderly-login-${theme}.png` });
  await p.context().close();
}
// theme toggle persists via cookie
{
  const p = await page("light");
  await p.goto(BASE + "/login"); await p.waitForSelector("form");
  await p.getByRole("button", { name: /الداكن/ }).first().click();
  ok("toggle sets dark", await p.evaluate(() => document.documentElement.classList.contains("dark")));
  await p.reload(); await p.waitForSelector("form");
  ok("dark persists after reload (cookie, server rendered)", await p.evaluate(() => document.documentElement.classList.contains("dark")));
  await p.context().close();
}
// store flow
{
  const p = await page("light", 430, 900);
  await p.goto(BASE + "/s/noor-store"); await p.waitForSelector("form");
  const plus = p.getByRole("button", { name: "زيادة" });
  await plus.nth(0).click(); await plus.nth(0).click(); await plus.nth(2).click();
  await p.getByLabel("المحافظة").selectOption("القاهرة");
  await p.getByLabel("كود الخصم").fill("welcome10");
  await p.getByRole("button", { name: "تطبيق" }).click();
  await p.waitForTimeout(400);
  const txt = await p.locator("body").innerText();
  ok("coupon applied message", txt.includes("تم تطبيق الكود"));
  ok("free shipping reached (1240 > 1000)", txt.includes("التوصيل عليك مجاني") || txt.includes("مجاني"));
  ok("WhatsApp contact button on store", (await p.locator('a[href^="https://wa.me/"]').count()) >= 1);
  ok("no support button on store page", (await p.getByLabel("كلّم فريق Orderly على واتساب").count()) === 0);
  await p.screenshot({ path: `${OUT}/orderly-store-cart.png`, fullPage: true });
  await p.getByLabel("الاسم").fill("سارة محمود");
  await p.getByLabel("رقم الموبايل").fill("01012345670");
  await p.getByLabel("العنوان").fill("شارع التحرير 12");
  await p.getByLabel("رقم الموبايل").blur();
  await p.waitForTimeout(700);
  await p.getByRole("button", { name: "ابعت الطلب" }).click();
  await p.waitForSelector("text=وصل طلبك للمتجر");
  ok("order sent", true);
  await p.context().close();
}
// store, abandoned lead + dashboard pages
{
  const p = await page("dark", 1280, 900);
  await p.goto(BASE + "/s/noor-store"); await p.waitForSelector("form");
  await p.getByRole("button", { name: "زيادة" }).nth(1).click();
  await p.getByLabel("الاسم").fill("كريم علي");
  await p.getByLabel("رقم الموبايل").fill("01098765432");
  await p.getByLabel("رقم الموبايل").blur();
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/orderly-store-dark.png`, fullPage: true });
  await p.goto(BASE + "/login"); await p.waitForSelector("form");
  await p.getByLabel("البريد الإلكتروني").fill("demo@orderly.app");
  await p.getByLabel("كلمة السر").fill("demo1234");
  await p.getByRole("button", { name: "دخول" }).last().click();
  await p.waitForURL("**/dashboard");
  for (const [path, marker, file] of [["/dashboard/offers", "أكواد الخصم", "offers"], ["/dashboard/leads", "كريم علي", "leads"], ["/dashboard/profit", "صافي الربح", "profit"], ["/dashboard/orders", "تصدير CSV", "orders"]]) {
    await p.goto(BASE + path); await p.waitForSelector(`text=${marker}`, { timeout: 8000 }).then(() => ok(`${path} shows "${marker}"`, true)).catch(() => ok(`${path} shows "${marker}"`, false));
    await p.screenshot({ path: `${OUT}/orderly-${file}-dark.png`, fullPage: false });
  }
  // csv download
  await p.goto(BASE + "/dashboard/orders"); await p.waitForSelector("text=تصدير CSV");
  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "تصدير CSV" }).click()]);
  ok("csv download", /^orders-.*\.csv$/.test(dl.suggestedFilename()));
  // invoice
  await p.goto(BASE + "/dashboard/orders"); 
  await p.locator('a[href^="/dashboard/orders/"]:not([href$="/new"])').first().click();
  await p.waitForURL(/\/dashboard\/orders\/[^/]+$/);
  const id = p.url().split("/").pop();
  await p.goto(BASE + `/dashboard/orders/${id}/invoice`); await p.waitForSelector("text=فاتورة");
  ok("invoice page", true);
  await p.context().close();
}
// security headers
{
  const r = await fetch(BASE + "/s/noor-store");
  const h = Object.fromEntries(r.headers);
  ok("CSP header", (h["content-security-policy"] || "").includes("script-src 'self' 'nonce-"));
  ok("x-content-type-options", h["x-content-type-options"] === "nosniff");
  ok("frame protection", /frame-ancestors 'none'|DENY/i.test((h["content-security-policy"] || "") + (h["x-frame-options"] || "")));
}
await b.close();
console.log(results.filter((r) => r[0] === "FAIL").length + " failed of " + results.length);
console.log("console/page errors:", errors.length); errors.slice(0, 5).forEach((e) => console.log(" -", e.slice(0, 200)));
