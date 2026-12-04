/** Writes docs/security-function-audit.md from a live database: every function in `public` with its definer flag,
 * its search_path pin, the API roles that may execute it and the caller check inside it.
 *
 * Usage: DATABASE_URL=postgres://... node scripts/function-audit.mjs
 * Read-only: the only statement it runs is a select over pg_proc.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required (read-only role is enough).");
  process.exit(2);
}
const client = new pg.Client({ connectionString: url, ssl: url.includes("supabase") ? { rejectUnauthorized: false } : undefined });
await client.connect();
const { rows } = await client.query(`
  select p.proname as name,
         pg_get_function_identity_arguments(p.oid) as args,
         p.prosecdef as secdef,
         p.prorettype = 'pg_catalog.trigger'::regtype as trg,
         coalesce(array_to_string(p.proconfig, ','), '') as cfg,
         (select string_agg(r.rolname, ',' order by r.rolname) from aclexplode(p.proacl) a join pg_roles r on r.oid = a.grantee
            where r.rolname in ('anon', 'authenticated', 'service_role')) as grants,
         p.prosrc as src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'`);

// Row-level security map: read from pg_policies and pg_class so the counts and the deny-all list
// are never typed by hand and never go stale.
const rls = (await client.query(`
  select
    (select count(*) from pg_policies where schemaname = 'public') as policies,
    (select count(distinct tablename) from pg_policies where schemaname = 'public') as policy_tables,
    (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity) as rls_tables,
    (select coalesce(json_agg(c.relname order by c.relname), '[]'::json) from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
        and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)) as deny_all`
)).rows[0];
await client.end();

const SIGNIN = new Set(["admin_access", "admin_email_verified", "admin_issue_email_code", "admin_totp_required", "admin_verify_email_code"]);

function guard(r) {
  if (r.trg) return "trigger (not callable)";
  if (r.src.includes("assert_admin_aal2()")) return "assert_admin_aal2 (admin + aal2)";
  if (r.src.includes("is_admin()")) return "is_admin()";
  if (r.src.includes("auth.uid()")) {
    const extra = [];
    if (r.src.includes("seller_is_suspended()")) extra.push("suspension");
    if (r.src.includes("seller_is_active()")) extra.push("active-only");
    return "auth.uid()" + (extra.length ? ` + ${extra.join(" + ")}` : "");
  }
  return "none";
}

function klass(r) {
  const g = r.grants ?? "";
  if (r.trg) return "Trigger and internal functions";
  if (r.secdef && g.includes("authenticated") && r.src.includes("assert_admin_aal2()")) return "Admin surface (aal2-gated)";
  if (SIGNIN.has(r.name)) return "Admin sign-in probes (aal1 by design)";
  if (r.secdef && g.includes("authenticated")) return "Merchant / signed-in surface";
  if (r.secdef && g.includes("service_role")) return "Server-only (service_role)";
  if (!r.secdef) return "Invoker-rights helpers";
  return "Owner-only";
}

const ORDER = [
  "Admin surface (aal2-gated)",
  "Admin sign-in probes (aal1 by design)",
  "Merchant / signed-in surface",
  "Server-only (service_role)",
  "Invoker-rights helpers",
  "Trigger and internal functions",
  "Owner-only",
];
const groups = new Map();
for (const r of rows) {
  const k = klass(r);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}
const out = [];
out.push("# Database function audit\n");
out.push(
  `Generated from the live database on ${new Date().toISOString().slice(0, 10)} by \`scripts/function-audit.mjs\`, which reads \`pg_proc\`, \`aclexplode\`, the function bodies, \`pg_policies\` and \`pg_class\`. ${rows.length} functions in \`public\`.\n`,
);
out.push(
  "Every function is listed with its signature, whether it is `SECURITY DEFINER`, its `search_path` pin, the API roles that may execute it, and the caller check inside it. A `SECURITY DEFINER` function runs as the owner, so row level security does not apply inside it: the check in the body is the only gate, which is why each one is listed with its guard.\n",
);
out.push("## Rules this audit holds every function to\n");
out.push(
  "1. A `SECURITY DEFINER` function pins `search_path` (`public, pg_temp`, plus `auth` where it reads `auth.users` or `auth.sessions`). No definer function relies on the caller's path.\n" +
    "2. No `SECURITY DEFINER` function is executable by `anon`, and `anon` cannot create objects in `public`.\n" +
    "3. Every signed-in callable function reads the caller from `auth.uid()` or runs the admin check. `free_plan_limit()` is the single exception: it returns a public number.\n" +
    "4. Every admin function that changes data or reads private data runs `assert_admin_aal2()`. The five sign-in probes run `is_admin()` instead, because they are what produces the second factor.\n" +
    "5. Merchant-facing functions check `auth.uid()` and refuse a suspended account through `seller_is_suspended()`. The restrictive policies on the merchant tables do not protect a definer function, so the guard in the body is what enforces the freeze.\n",
);
out.push("## Summary\n");
out.push("| class | functions |");
out.push("| --- | --- |");
for (const k of ORDER) if (groups.has(k)) out.push(`| ${k} | ${groups.get(k).length} |`);
out.push("");
for (const k of ORDER) {
  if (!groups.has(k)) continue;
  out.push(`## ${k}\n`);
  out.push("| function | definer | search_path | executable by | caller check |");
  out.push("| --- | --- | --- | --- | --- |");
  for (const r of groups.get(k).sort((a, b) => (a.name + a.args).localeCompare(b.name + b.args))) {
    const pin = r.cfg.startsWith('search_path=""') ? "pinned (empty)" : r.cfg.includes("search_path") ? "pinned" : r.secdef ? "**none**" : "—";
    out.push(`| \`${r.name}(${r.args})\` | ${r.secdef ? "yes" : "no"} | ${pin} | ${r.grants ?? "owner only"} | ${guard(r)} |`);
  }
  out.push("");
}
out.push("## Paymob webhook trust (curated, not generated)\n");
out.push(
  "The HMAC secret is per seller, never shared. The callback URL itself carries the seller id\n" +
    "(`/api/webhooks/paymob/<seller id>`); the handler loads that seller's own sealed Paymob row with\n" +
    "`get_gateway_for_webhook` and verifies the signature with that seller's HMAC secret only. A\n" +
    "callback signed by any other account fails. After the signature, the integration id must be on\n" +
    "the seller's own allowlist, the Paymob order id must match the intention stored at pay time\n" +
    "(0072), and the amount is read from the locked order row, never from the payload.\n",
);
out.push("## Row-level security map\n");
out.push(
  `${rls.policies} policies cover ${rls.policy_tables} tables directly. ${rls.rls_tables} tables have RLS enabled; ` +
    `${rls.deny_all.length} of them have no policy at all (${rls.deny_all.join(", ")}): intentionally deny-all, ` +
    "reached only through the service role or security-definer functions. `platform_settings` is read through the whitelist view " +
    "`platform_settings_public` (0074/0075).\n",
);

mkdirSync("docs", { recursive: true });
writeFileSync("docs/security-function-audit.md", out.join("\n"));
console.log(`docs/security-function-audit.md written: ${rows.length} functions`);
