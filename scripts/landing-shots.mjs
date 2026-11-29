// usage: node scripts/landing-shots.mjs <prefix>  (needs a running server on :3111, or BASE env)
import { chromium } from "playwright";
const BASE = process.env.BASE || "http://localhost:3111", pre = process.argv[2] || "after";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
for (const [n, vp, mob] of [["desktop", { width: 1360, height: 860 }, false], ["mobile", { width: 390, height: 844 }, true]]) {
  const ctx = await b.newContext({ viewport: vp, isMobile: mob, locale: "ar-EG" });
  const p = await ctx.newPage();
  await p.goto(BASE + "/"); await p.waitForTimeout(1200);
  const h = await p.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < h; y += 400) { await p.evaluate((v) => window.scrollTo(0, v), y); await p.waitForTimeout(250); }
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(600);
  await p.screenshot({ path: `shots/${pre}-landing-${n}-full.png`, fullPage: true });
  await ctx.close();
}
await b.close();
