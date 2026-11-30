import { chromium } from "playwright";
import pg from "/home/sandbox/proj/node_modules/pg/lib/index.js";
import fs from "fs";
import { createHmac } from "crypto";
const URL_ = "https://orderly-eg.vercel.app", SB = "https://wtbsaufjnfgscoczeksm.supabase.co";
const svc = fs.readFileSync("/tmp/sb/service", "utf8").trim();
const pepper = fs.readFileSync(process.env.HOME + "/.pepper", "utf8").trim();
const EMAIL = `orderly-qa-reset${Date.now() % 100000}@gmail.com`, OLD = "OldPass#2026x", NEW = "NewPass#2026y";
const db = new pg.Client({ host: "aws-0-eu-west-1.pooler.supabase.com", port: 5432, database: "postgres", user: "postgres.wtbsaufjnfgscoczeksm", password: fs.readFileSync("/home/sandbox/.vault/orderly-database-password-82a851/password", "utf8").trim(), ssl: { rejectUnauthorized: false } });
await db.connect();
const r = await fetch(`${SB}/auth/v1/admin/users`, { method: "POST", headers: { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: OLD, email_confirm: true, user_metadata: { store_name: "اختبار", owner_name: "اختبار", phone: "01000000099" } }) });
const uid = (await r.json()).id; console.log("user", uid ? "created" : "FAILED");
const out = (k, ok, d = "") => console.log(ok ? "PASS" : "FAIL", k, d);
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "ar-EG" });
const p = await ctx.newPage();
try {
  // unknown email: same message
  await p.goto(URL_ + "/forgot-password"); await p.fill("#email", "orderly-qa-nobody-" + Date.now() % 1000 + "@gmail.com"); await p.click('button:has-text("ابعت الكود")');
  await p.waitForSelector("#code", { timeout: 15000 });
  const m1 = await p.locator("p.bg-brand-50").innerText();
  out("unknown email shows the same screen and message", /لو البريد مسجل/.test(m1), m1);
  await ctx.clearCookies();
  await p.goto(URL_ + "/forgot-password"); await p.fill("#email", EMAIL); await p.click('button:has-text("ابعت الكود")');
  await p.waitForSelector("#code", { timeout: 15000 });
  const m2 = await p.locator("p.bg-brand-50").innerText();
  out("known email shows the identical message", m2 === m1, m2);
  const rows = (await db.query("select expires_at - now() as left from password_reset_codes where user_id=$1", [uid])).rows;
  out("a code row exists for the real account only", rows.length === 1);
  out("resend button counts down", /بعد \d+ ثانية/.test(await p.locator('button:has-text("إعادة إرسال")').innerText()));
  // plant a known code (the real one went to the mailbox)
  const hash = createHmac("sha256", pepper).update(`${uid}:reset:123456`).digest("hex");
  await db.query("update password_reset_codes set code_hash=$2, attempts=0 where user_id=$1", [uid, hash]);
  await p.fill("#code", "000000"); await p.fill("#new-password", NEW); await p.fill("#confirm-password", NEW); await p.click('button:has-text("تغيير كلمة السر")');
  await p.waitForSelector("text=الكود غير صحيح", { timeout: 15000 }); out("wrong code refused", true);
  await p.fill("#confirm-password", NEW + "x"); await p.click('button:has-text("تغيير كلمة السر")');
  await p.waitForSelector("text=غير متطابقتين"); out("mismatching passwords refused before sending", true);
  await p.fill("#confirm-password", NEW); await p.fill("#code", "123456"); await p.click('button:has-text("تغيير كلمة السر")');
  await p.waitForURL(/\/login\?reset=1/, { timeout: 20000 }); out("right code: redirected to login", true);
  out("login shows the changed-password notice", await p.waitForSelector("text=اتغيرت كلمة السر", { timeout: 5000 }).then(() => true, () => false));
  const used = (await db.query("select count(*) n from password_reset_codes where user_id=$1", [uid])).rows[0].n;
  out("code consumed", used === "0");
  // old password fails, new works
  await p.fill("#email", EMAIL); await p.fill("#password", OLD); await p.click('button[type=submit]'); await p.waitForTimeout(3000);
  out("old password no longer works", /\/login/.test(p.url()));
  await p.fill("#password", NEW); await p.click('button[type=submit]'); await p.waitForURL(/dashboard/, { timeout: 20000 }).then(() => out("new password logs in", true), () => out("new password logs in", false, p.url()));
  // replay of the same code
  const p2 = await (await b.newContext({ locale: "ar-EG" })).newPage();
  await p2.goto(URL_ + "/forgot-password"); await p2.fill("#email", EMAIL); await p2.click('button:has-text("ابعت الكود")'); await p2.waitForSelector("#code");
  await p2.fill("#code", "123456"); await p2.fill("#new-password", "Another#2026z"); await p2.fill("#confirm-password", "Another#2026z"); await p2.click('button:has-text("تغيير كلمة السر")');
  await p2.waitForSelector("text=الكود غير صحيح", { timeout: 15000 }); out("old code cannot be replayed", true);
  const p3 = await (await b.newContext({ locale: "ar-EG" })).newPage();
  await db.query("delete from rate_limits where scope like 'reset%'").catch(() => {});
  await p3.goto(URL_ + "/forgot-password"); await p3.fill("#email", EMAIL); await p3.click('button:has-text("ابعت الكود")'); await p3.waitForSelector("#code");
  let last = "";
  for (let i = 0; i < 6; i++) { await p3.fill("#code", String(100000 + i)); await p3.fill("#new-password", NEW + "q"); await p3.fill("#confirm-password", NEW + "q"); await p3.click('button:has-text("تغيير كلمة السر")'); await p3.waitForTimeout(1500); last = await p3.locator("p.text-rose-600, [role=alert]").first().innerText().catch(() => "?"); console.log(" attempt", i + 1, last); }
  out("lockout after 5 wrong codes", /محاولات كتير/.test(last), last);
} catch (e) { console.log("ERROR", e.message.slice(0, 200)); }
await b.close();
await fetch(`${SB}/auth/v1/admin/users/${uid}`, { method: "DELETE", headers: { apikey: svc, Authorization: `Bearer ${svc}` } });
console.log("cleanup user:", (await db.query("select count(*) n from auth.users where id=$1", [uid])).rows[0].n === "0" ? "removed" : "STILL THERE");
await db.end();
