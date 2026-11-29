import { chromium } from "playwright";
const BASE = process.env.BASE || "http://localhost:3111", pre = process.argv[2] || "before";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const pages = [["home", "/"], ["login", "/login"], ["register", "/register"], ["dashboard", "/dashboard"]];
for (const theme of ["light", "dark"]) for (const [n, vp, mob] of [["desktop", { width: 1360, height: 800 }, false], ["mobile", { width: 390, height: 844 }, true]]) {
  const ctx = await b.newContext({ viewport: vp, isMobile: mob, locale: "ar-EG" });
  await ctx.addCookies([{ name: "orderly-theme", value: theme, url: BASE }]);
  const p = await ctx.newPage();
  for (const [name, path] of pages) {
    await p.goto(BASE + path); await p.waitForTimeout(900);
    await p.screenshot({ path: `shots/${pre}-${name}-${theme}-${n}.png` });
  }
  await ctx.close();
}
await b.close();
