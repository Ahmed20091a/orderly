// Visual check: dashboard CountUp + Meter rendering in demo mode (production build).
import { spawn } from "node:child_process";
import fs2 from "node:fs";
import { chromium } from "playwright";

const PORT = 3113, BASE = `http://localhost:${PORT}`;
const server = spawn("npx", ["next", "start", "-p", String(PORT)], { env: { ...process.env, NEXT_PUBLIC_DEMO_MODE: "true", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", NEXT_PUBLIC_DEMO_SEED_PW: "demo1234" }, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", (d) => fs2.appendFileSync("/tmp/dashsrv.log", d));
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
async function session(mobile) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, locale: "ar-EG" } : { viewport: { width: 1360, height: 860 }, locale: "ar-EG" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("response", (r) => { if (r.status() >= 500) errors.push(`500 ${r.url()}`); });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return page;
}
try {
  for (const [name, mobile] of [["dash-desktop", false], ["dash-mobile", true]]) {
    const p = await session(mobile);
    await p.goto(BASE + "/login");
    await p.fill('input[type="email"]', "demo@orderly.app");
    await p.fill('input[type="password"]', "demo1234");
    await p.click('button[type="submit"]');
    await p.waitForURL(/dashboard/, { timeout: 15000 }).catch(() => {});
    console.log(name, "url after login:", p.url());
    await p.waitForTimeout(2500); // let CountUp finish
    await p.screenshot({ path: `shots/${name}-countup.png` });
    const body = await p.textContent("body");
    console.log(name, "has progress label:", /نسبة التقدم/.test(body));
    // capture mid-animation too
    await p.goto(BASE + "/");
    await p.goto(BASE + "/dashboard");
    await p.waitForTimeout(250);
    await p.screenshot({ path: `shots/${name}-countup-mid.png` });
    await p.close();
  }
  console.log("console/page errors:", errors.length ? errors : "none");
} finally { await browser.close(); server.kill(); }
