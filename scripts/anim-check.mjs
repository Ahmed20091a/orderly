import { chromium } from "playwright";
const BASE="http://localhost:3111";
const b=await chromium.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox"]});
const out={};
// 1 no-JS: content visible
{const c=await b.newContext({javaScriptEnabled:false,viewport:{width:1360,height:860}});const p=await c.newPage();await p.goto(BASE+"/");
 out.noJsHidden=await p.evaluate(()=>[...document.querySelectorAll(".reveal-hidden")].length);
 out.noJsText=(await p.evaluate(()=>document.body.innerText.length));await c.close();}
// 2 reduced motion
{const c=await b.newContext({reducedMotion:"reduce",viewport:{width:390,height:844},isMobile:true});const p=await c.newPage();await p.goto(BASE+"/");await p.waitForTimeout(800);
 out.rmHidden=await p.evaluate(()=>document.querySelectorAll(".reveal-hidden").length);
 out.rmAnim=await p.evaluate(()=>document.querySelector("header").getAnimations().length && getComputedStyle(document.querySelector("header")).animationDuration);await c.close();}
// 3 normal mobile: menu open, screenshots
{const c=await b.newContext({viewport:{width:390,height:844},isMobile:true,locale:"ar-EG"});const p=await c.newPage();
 const errs=[];p.on("pageerror",e=>errs.push(String(e)));
 await p.goto(BASE+"/");await p.waitForTimeout(150);await p.screenshot({path:"shots/anim-mobile-load-early.png"});
 await p.waitForTimeout(1200);await p.screenshot({path:"shots/anim-mobile-hero.png"});
 await p.click('button[aria-label="القائمة"]');await p.waitForTimeout(500);await p.screenshot({path:"shots/anim-mobile-menu.png"});
 await p.keyboard.press("Escape");await p.waitForTimeout(200);
 out.menuClosedByEsc=await p.evaluate(()=>!document.querySelector(".menu-enter"));
 await p.click('button[aria-label="القائمة"]');await p.mouse.click(200,600);await p.waitForTimeout(200);
 out.menuClosedByOutside=await p.evaluate(()=>!document.querySelector(".menu-enter"));
 await p.evaluate(()=>window.scrollTo(0,1400));await p.waitForTimeout(900);await p.screenshot({path:"shots/anim-mobile-scroll.png"});
 out.hScroll=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);out.errs=errs;await c.close();}
// 4 desktop + tablet + overflow
for(const [n,w,h] of [["desktop",1360,860],["tablet",820,1100]]){const c=await b.newContext({viewport:{width:w,height:h},locale:"ar-EG"});const p=await c.newPage();
 await p.goto(BASE+"/");await p.waitForTimeout(1500);await p.screenshot({path:`shots/anim-${n}-hero.png`});
 const link=p.locator("nav a.nav-link").first();if(await link.isVisible()){await link.hover();await p.waitForTimeout(350);await p.screenshot({path:`shots/anim-${n}-navhover.png`,clip:{x:0,y:0,width:w,height:80}});}
 const H=await p.evaluate(()=>document.body.scrollHeight);for(let y=0;y<H;y+=500){await p.evaluate(v=>scrollTo(0,v),y);await p.waitForTimeout(120);}
 await p.waitForTimeout(800);
 out[n+"StillHidden"]=await p.evaluate(()=>document.querySelectorAll(".reveal-hidden").length);
 out[n+"Overflow"]=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);await c.close();}
// 5 auth page pages load
{const c=await b.newContext({viewport:{width:390,height:844},isMobile:true});const p=await c.newPage();
 for(const u of ["/login","/join","/s/demo","/contact"]){const r=await p.goto(BASE+u);await p.waitForTimeout(700);out["p"+u]=r.status();}await c.close();}
console.log(JSON.stringify(out,null,1));await b.close();
