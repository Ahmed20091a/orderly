import { chromium } from "playwright";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const base="https://orderly-eg.vercel.app";
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "ar-EG" });
const p = await ctx.newPage();
await p.goto(base+"/login",{waitUntil:"load"}); await p.waitForTimeout(1500);
await p.locator('input[type=email]').first().fill("orderly-qa-src@example.test");
await p.locator('input[type=password]').first().fill("Qa-Test-9283-xyz");
await p.locator('button[type=submit]').first().click();
await p.waitForURL(/dashboard/,{timeout:20000}).catch(()=>{});
console.log("after login", p.url());
const paths=["/dashboard","/dashboard/orders","/dashboard/store","/dashboard/leads","/dashboard/offers","/dashboard/profit","/dashboard/settings","/dashboard/gateways","/","/login","/register","/stores"];
for (const w of [320,360,390,430,768,1024]) {
  await p.setViewportSize({width:w,height:800});
  for (const path of paths) {
    const r = await p.goto(base+path,{waitUntil:"load"}).catch(()=>null);
    await p.waitForTimeout(700);
    const o = await p.evaluate(()=>({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth}));
    const st = r?r.status():0;
    if (o.sw>o.cw+1 || st>=400) console.log("ISSUE",w,path,st,o.sw,o.cw);
  }
}
console.log("sweep done");
await b.close();
