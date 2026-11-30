/**
 * Real PostgreSQL harness (not PGlite). Starts a throw-away PostgreSQL server
 * from the `embedded-postgres` package (real PG binaries, many connections),
 * or uses DATABASE_URL (a superuser URL) if one is given.
 *
 * Supabase pieces that do not exist in plain Postgres are stubbed the way
 * Supabase defines them: auth.users, auth.uid(), auth.jwt(), and the three API
 * roles anon / authenticated / service_role. Everything else (tables, triggers,
 * policies, grants, functions) is the real migration set, including pgcrypto.
 */
import { readFileSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const MIGRATIONS = [
  "0001_init.sql",
  "0002_seed.sql",
  "0003_security_hardening.sql",
  "0004_round2_hardening.sql",
  "0005_round3_hardening.sql",
  "0006_round4_audit_nonempty.sql",
  "0007_storefront_customers.sql",
  "0008_store_pricing_leads.sql",
  "0009_pgcrypto_search_path.sql",
  "0010_gateways.sql",
  "0011_admin_email_code.sql",
  "0012_daily_digest.sql",
  "0013_support_number.sql",
  "0014_open_stores.sql",
  "0015_open_stores_ready.sql",
  "0016_signup_codes.sql",
  "0017_one_account_per_email.sql",
  "0018_open_products.sql",
  "0019_commerce_safety.sql",
  "0020_review_fixes.sql",
  "0021_account_exists.sql",
  "0022_privacy_retention.sql",
  "0023_payment_txn_guard.sql",
  "0024_password_reset_codes.sql",
  "0025_google_profiles.sql",
  "0026_seller_sources.sql",
  "0027_reset_issue_lock.sql",
  "0028_trigger_function_grants.sql",
  "0029_round7_fixes.sql",
  "0030_coupon_recheck.sql",
  "0031_platform_connections.sql",
  "0032_fingerprint_expiry.sql",
  "0033_platform_pull.sql",
  "0034_signup_code_hour_cap.sql",
  "0035_due_pulls_order.sql",
  "0036_review_round_pack4.sql",
  "0037_least_privilege_fingerprint.sql",
  "0038_null_pricing_policy.sql",
  "0039_default_privileges.sql",
  "0040_admin_signin_audit.sql",
  "0041_suspended_freeze.sql",
  "0042_audit_target_strict.sql",
  "0043_default_function_privileges.sql",
  "0044_one_profile_per_login.sql",
  "0045_shopify_id_cursor.sql",
  "0046_one_profile_serialize.sql",
  "0047_google_rotation_marker.sql",
  "0048_google_link_marks_rotation.sql",
];

const migrationSql = (name) =>
  readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");

const AUTH_STUBS = `
  -- the hosted database keeps pgcrypto in the extensions schema; mirror that layout
  create schema if not exists extensions;
  create extension if not exists pgcrypto schema extensions;
  create schema if not exists auth;
  create table if not exists auth.users (
    id uuid primary key,
    email text,
    email_confirmed_at timestamptz,
    raw_user_meta_data jsonb default '{}'::jsonb,
    raw_app_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now()
  );
  create unique index if not exists users_email_unique on auth.users (lower(email));
  create table if not exists auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, provider text not null, identity_data jsonb default '{}'::jsonb, created_at timestamptz default now());
  create table if not exists auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade);
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  $$;
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.jwt() to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`;

let server = null;
let adminUrl = process.env.DATABASE_URL ?? null;
let counter = 0;

export async function startServer() {
  if (adminUrl) return { url: adminUrl, version: "external" };
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const dir = mkdtempSync(join(tmpdir(), "orderly-pg-"));
  const port = 54000 + Math.floor(Math.random() * 3000);
  const instance = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: "postgres",
    port,
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await instance.initialise();
  await instance.start();
  server = { instance, dir };
  adminUrl = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  const version = (await client.query("show server_version")).rows[0].server_version;
  const maxConn = (await client.query("show max_connections")).rows[0].max_connections;
  await client.query(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
    end $$;`);
  await client.end();
  return { url: adminUrl, version: `PostgreSQL ${version}, max_connections=${maxConn}` };
}

export async function stopServer() {
  if (server) {
    const current = server;
    server = null;
    try {
      await current.instance.stop();
    } finally {
      rmSync(current.dir, { recursive: true, force: true });
    }
  }
}

/** Creates a fresh database with the stubs and the chosen migrations applied. */
export async function freshDb(migrations = MIGRATIONS) {
  const name = `t${Date.now()}_${counter++}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${name} template template0 encoding 'UTF8' lc_collate 'C' lc_ctype 'C'`);
  await admin.query(`alter database ${name} set search_path = "$user", public, extensions`);
  await admin.end();
  const url = adminUrl.replace(/\/[^/]*$/, `/${name}`);
  const owner = new pg.Client({ connectionString: url });
  owner.on("error", () => {});
  await owner.connect();
  await owner.query(AUTH_STUBS);
  for (const file of migrations) await owner.query(migrationSql(file));
  return { name, url, owner };
}

export async function connect(url) {
  const client = new pg.Client({ connectionString: url });
  // a server shutdown after the checks must not surface as an unhandled error event
  client.on("error", () => {});
  await client.connect();
  return client;
}

/** Acts like PostgREST: switch role and set the JWT claims for this session. */
export async function actAs(client, who) {
  await client.query("reset role");
  if (who.role === "owner") return;
  await client.query(`set role ${who.role}`);
  const claims = who.sub ? { sub: who.sub, role: who.role, aal: who.aal ?? "aal1", ...(who.session ? { session_id: who.session } : {}) } : { role: who.role };
  await client.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
}

export async function expectError(client, sql, params = []) {
  await client.query("savepoint expect_err").catch(() => {});
  try {
    await client.query(sql, params);
    return null;
  } catch (error) {
    await client.query("rollback to savepoint expect_err").catch(() => {});
    return error.message;
  }
}

/** Tiny reporter: prints PASS/FAIL, writes reports/<suite>.json, sets the exit code. */
export function createSuite(name) {
  const results = [];
  return {
    check(title, ok, detail = "") {
      results.push({ title, ok: Boolean(ok), detail });
      console.log(`${ok ? "PASS" : "FAIL"}  ${title}${detail ? `  - ${detail}` : ""}`);
    },
    finish(extra = {}) {
      const failed = results.filter((r) => !r.ok).length;
      mkdirSync(new URL("../../reports/", import.meta.url), { recursive: true });
      writeFileSync(
        new URL(`../../reports/${name}.json`, import.meta.url),
        JSON.stringify({ suite: name, total: results.length, failed, ...extra, results }, null, 2),
      );
      console.log(`\n[${name}] ${results.length - failed}/${results.length} checks passed`);
      if (failed > 0) process.exitCode = 1;
    },
  };
}

export const IDS = {
  A: "11111111-1111-4111-8111-111111111111",
  B: "22222222-2222-4222-8222-222222222222",
  ADMIN: "33333333-3333-4333-8333-333333333333",
  NOADMIN: "55555555-5555-4555-8555-555555555555",
};
