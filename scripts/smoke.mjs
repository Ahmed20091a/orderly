/** Post-deploy smoke check. Read-only: public pages, headers and the manifest. Usage: SITE=https://example node scripts/smoke.mjs */
const site = (process.env.SITE ?? "https://orderly-eg.vercel.app").replace(/\/$/, "");
let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`);
  if (!ok) failed += 1;
};
const get = async (path, init) => {
  const res = await fetch(site + path, { redirect: "manual", ...init });
  return { res, text: await res.text() };
};
for (const path of ["/", "/login", "/register", "/terms", "/privacy", "/join", "/forgot-password"]) {
  const { res, text } = await get(path);
  check(`${path} answers 200`, res.status === 200, String(res.status));
  if (path === "/") {
    check("home has one h1", (text.match(/<h1[\s>]/g) ?? []).length === 1);
    check("home title is exactly Orderly", /<title>Orderly<\/title>/.test(text));
  }
}
const home = await get("/");
const h = home.res.headers;
check("CSP header present", Boolean(h.get("content-security-policy")));
check("HSTS header present", Boolean(h.get("strict-transport-security")));
check("nosniff header present", h.get("x-content-type-options") === "nosniff");
const manifest = await get("/manifest.webmanifest");
let m = {};
try { m = JSON.parse(manifest.text); } catch { /* checked below */ }
check("manifest name and short_name are Orderly", m.name === "Orderly" && m.short_name === "Orderly");
for (const icon of m.icons ?? []) {
  const r = await fetch(site + icon.src);
  check(`icon ${icon.src} is an image`, r.status === 200 && /image\/png/.test(r.headers.get("content-type") ?? ""));
}
const dash = await get("/dashboard");
check("dashboard sends visitors without a session to login", dash.res.status >= 300 && dash.res.status < 400);
const admin = await get("/admin");
check("admin is not open without a session", admin.res.status !== 200 || /login|دخول/.test(admin.text.slice(0, 5000)));
const cron = await get("/api/cron/daily");
check("cron endpoint refuses calls without the secret", cron.res.status === 401 || cron.res.status === 403);
const env = await get("/.env");
check(".env is not served", env.res.status !== 200);
console.log(failed === 0 ? "\nsmoke: all checks passed" : `\nsmoke: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
