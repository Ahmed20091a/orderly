// Visual check of the WhatsApp story section in a demo-mode production build. No network, no real data.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright";

const PORT = 3114, BASE = `http://localhost:${PORT}`;
fs.writeFileSync("/tmp/wadsrv.log", "");
const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
  env: { ...process.env, NEXT_PUBLIC_DEMO_MODE: "true", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", NEXT_PUBLIC_DEMO_SEED_PW: "demo1234" },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.on("data", (d) => fs.appendFileSync("/tmp/wadsrv.log", d));
server.stderr.on("data", (d) => fs.appendFileSync("/tmp/wadsrv.log", d));
for (let i = 0; i < 90; i++) { try { if ((await fetch(BASE)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
const results = [];

async function open(opts, cookieDark) {
  const ctx = await browser.newContext(opts);
  if (cookieDark) await ctx.addCookies([{ name: "orderly-theme", value: "dark", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror ${e}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console ${m.text()}`); });
  page.on("response", (r) => { if (r.status() >= 500) errors.push(`500 ${r.url()}`); });
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  return { ctx, page };
}

const DONE = /اكتمل العرض/;

async function shoot(name, opts, { dark = false, animate = true } = {}) {
  const { ctx, page } = await open(opts, dark);
  const sec = page.locator("#whatsapp-demo");
  await sec.scrollIntoViewIfNeeded();
  const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  const info = { name, overflow: overflow.sw > overflow.iw ? `OVERFLOW ${overflow.sw}>${overflow.iw}` : "no-overflow" };
  if (!animate) {
    await page.waitForTimeout(1200);
    await sec.screenshot({ path: `shots/${name}-static.png` });
    info.state = (await page.locator("#whatsapp-demo").innerText()).includes("اكتمل العرض") ? "complete" : "static-complete";
    info.hasFullStory = (await page.locator("#whatsapp-demo").innerText()).includes("وصلني الطلب");
  } else {
    // let it start playing, capture mid-animation while a message is typing
    await page.waitForTimeout(1200);
    const midTyping = await page.locator(".wad-typing-on").count();
    await sec.screenshot({ path: `shots/${name}-mid.png` });
    info.typingDotsAtMid = midTyping;
    const pendingMid = await page.locator(".wad-pending").count();
    info.pendingAtMid = pendingMid;
    const t0 = Date.now();
    try { await page.locator("#whatsapp-demo").getByText(DONE).first().waitFor({ timeout: 30000 }); } catch { info.completeTimeout = true; }
    info.completeAfterMs = Date.now() - t0 + 1200;
    await page.waitForTimeout(400);
    await sec.screenshot({ path: `shots/${name}-final.png` });
    info.finalPending = await page.locator(".wad-pending").count();
    info.finalHasLastMsg = (await sec.innerText()).includes("وصلني الطلب");
  }
  // full-viewport context shot
  await page.screenshot({ path: `shots/${name}-viewport.png` });
  results.push(info);
  await ctx.close();
}

try {
  await shoot("wad-desktop", { viewport: { width: 1360, height: 900 }, locale: "ar-EG" });
  await shoot("wad-mobile", { viewport: { width: 390, height: 844 }, isMobile: true, locale: "ar-EG" });
  await shoot("wad-360", { viewport: { width: 360, height: 780 }, isMobile: true, locale: "ar-EG" });
  await shoot("wad-dark", { viewport: { width: 1360, height: 900 }, locale: "ar-EG" }, { dark: true });
  await shoot("wad-reduced", { viewport: { width: 1360, height: 900 }, locale: "ar-EG", reducedMotion: "reduce" }, { animate: false });
  console.log(JSON.stringify(results, null, 1));
  console.log("errors:", errors.length ? errors.slice(0, 10) : "none");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
