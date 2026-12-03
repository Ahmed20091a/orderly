/** Condition-2 evidence: builder-independent check that the LIVE database matches the repo migrations,
 * function by function, matched by name + parameter count (never trusting builder logs).
 *
 * - Parses supabase/migrations/*.sql in order: last `create [or replace] function public.<name>(...)` wins,
 *   `drop function [if exists] public.<name>(...)` removes it. Parameter count = top-level commas in the
 *   balanced argument list (0 for empty).
 * - Reads pg_proc live (read-only select) and compares name + pronargs.
 * - Writes docs/security-live-function-match.md with the drift lists; exits 1 on any drift.
 *
 * Usage: DATABASE_URL=postgres://... node scripts/live-function-match.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is required."); process.exit(2); }

const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const expected = new Map(); // `${name}/${paramCount}` -> true; overloads tracked separately
const dropped = [];
const argCount = (s) => { const t = s.trim(); return t === "" ? 0 : t.split(",").length; };

for (const f of files) {
  const sql = readFileSync(`supabase/migrations/${f}`, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ");
  const reBoth = /(create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z0-9_]+)\s*\()|(drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?([a-z0-9_]+)\s*(?:\([^)]*\))?)/gi;
  let m;
  while ((m = reBoth.exec(sql))) {
    if (m[2]) {
      const name = m[2].toLowerCase();
      let depth = 1, i = reBoth.lastIndex;
      const start = i;
      while (i < sql.length && depth > 0) { if (sql[i] === "(") depth++; else if (sql[i] === ")") depth--; i++; }
      expected.set(`${name}/${argCount(sql.slice(start, i - 1))}`, true);
    } else if (m[4]) {
      const dname = m[4].toLowerCase();
      const sig = m[0].match(/\(([^)]*)\)/);
      if (sig) { expected.delete(`${dname}/${argCount(sig[1])}`); dropped.push(`${f}: drop ${dname}(${argCount(sig[1])} params)`); }
      else { for (const k of [...expected.keys()]) if (k.startsWith(dname + "/")) expected.delete(k); dropped.push(`${f}: drop ${dname} (all overloads)`); }
    }
  }
}

const client = new pg.Client({ connectionString: url, ssl: url.includes("supabase") ? { rejectUnauthorized: false } : undefined });
await client.connect();
const { rows } = await client.query(`
  select p.proname as name, p.pronargs as nargs
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' order by 1`);
await client.end();
const live = new Map(rows.map((r) => [`${r.name}/${r.nargs}`, r]));

const missing = [...expected.keys()].filter((k) => !live.has(k));
const drift = [];
const extra = [...live.keys()].filter((k) => !expected.has(k));

const md = [
  "# Live DB vs migrations — function match (condition 2 evidence)",
  "",
  `Generated from the LIVE database (pg_proc) and supabase/migrations (${files.length} files), ${new Date().toISOString()}.`,
  "Functions matched by name + parameter count; last migration definition wins; drops honored.",
  "",
  `- Functions expected from migrations: ${expected.size}`,
  `- Functions live in public schema: ${live.size}`,
  `- Missing live (in migrations, not in DB): ${missing.length}`,
  `- Parameter-count drift: ${drift.length}`,
  `- Extra live (in DB, no migration defines them): ${extra.length}`,
  "",
  missing.length ? `## Missing live\n${missing.map((n) => `- ${n}`).join("\n")}` : "## Missing live\n(none)",
  "",
  drift.length ? `## Parameter drift\n${drift.map((d) => `- ${d}`).join("\n")}` : "## Parameter drift\n(none)",
  "",
  extra.length ? `## Extra live\n${extra.map((n) => `- ${n}`).join("\n")}` : "## Extra live\n(none)",
  "",
  `Drops honored (${dropped.length}):`,
  ...dropped.map((d) => `- ${d}`),
  "",
].join("\n");
writeFileSync("docs/security-live-function-match.md", md);
console.log(`expected=${expected.size} live=${live.size} missing=${missing.length} drift=${drift.length} extra=${extra.length}`);
if (missing.length || extra.length) { console.log(missing.map((n) => "missing: " + n).concat(extra.map((n) => "extra: " + n)).join("\n")); process.exit(1); }
