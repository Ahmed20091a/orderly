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
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const MIGRATIONS_DIR = new URL("../../supabase/migrations/", import.meta.url);

/**
 * Discover every SQL migration automatically instead of trusting a hardcoded
 * list: a file added to the folder without a list update can no longer be
 * skipped silently, and a numbering gap or duplicate fails explicitly.
 */
export function discoverMigrations() {
  const sqlFiles = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name);
  if (sqlFiles.length === 0) throw new Error("Migration discovery failed: no SQL migrations found.");
  const migrations = sqlFiles.map((filename) => {
    const match = filename.match(/^(\d{4,})_([a-zA-Z0-9][a-zA-Z0-9_-]*)\.sql$/);
    if (!match) throw new Error(`Invalid migration filename: ${filename}. Expected NNNN_description.sql.`);
    const sequence = Number(match[1]);
    if (!Number.isSafeInteger(sequence) || sequence <= 0) throw new Error(`Invalid migration sequence: ${filename}`);
    return { filename, sequence };
  });
  migrations.sort((a, b) => a.sequence - b.sequence);
  if (migrations[0].sequence !== 1) throw new Error(`Migration sequence must start at 0001. Found ${migrations[0].filename}.`);
  for (let i = 0; i < migrations.length; i++) {
    const current = migrations[i];
    if (i > 0 && current.sequence === migrations[i - 1].sequence) {
      throw new Error(`Duplicate migration sequence ${current.sequence}: ${migrations[i - 1].filename} and ${current.filename}.`);
    }
    const expected = i + 1;
    if (current.sequence !== expected) {
      throw new Error(`Migration sequence gap detected: expected ${String(expected).padStart(4, "0")}, found ${current.filename}.`);
    }
  }
  return migrations.map((migration) => migration.filename);
}

const MIGRATIONS = discoverMigrations();

const migrationSql = (name) => {
  const sql = readFileSync(new URL(name, MIGRATIONS_DIR), "utf8");
  if (!sql.trim()) throw new Error(`Migration file is empty: ${name}`);
  return sql;
};


const AUTH_STUBS = `
  -- the hosted database keeps pgcrypto in the extensions schema; mirror that layout
  create schema if not exists extensions;
  create extension if not exists pgcrypto schema extensions;
  create schema if not exists auth;
  create table if not exists auth.users (
    id uuid primary key,
    email text,
    encrypted_password text default '',
    email_confirmed_at timestamptz,
    raw_user_meta_data jsonb default '{}'::jsonb,
    raw_app_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now()
  );
  create unique index if not exists users_email_unique on auth.users (lower(email));
  create table if not exists auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, provider text not null, identity_data jsonb default '{}'::jsonb, created_at timestamptz default now());
  create table if not exists auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade);
  create table if not exists auth.mfa_factors (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    friendly_name text,
    factor_type text not null default 'totp',
    status text not null default 'unverified',
    created_at timestamptz default now(),
    updated_at timestamptz default now()
  );
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  $$;
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  -- the test harness bootstraps a session row and the claims helpers on the API
  -- connection (PostgREST does this itself); the login role needs exactly that much
  grant usage on schema auth to authenticator;
  grant execute on function auth.jwt() to authenticator;
  grant execute on function auth.uid() to authenticator;
  grant select, insert on auth.sessions to authenticator, authenticated, service_role;
  grant select on auth.users to authenticator, authenticated, service_role;
  grant execute on function auth.jwt() to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`;

let server = null;
let adminUrl = null;
let counter = 0;
const createdDatabases = new Set();
const harnessClients = new Set();

/** The harness creates and drops databases: refuse anything but a disposable loopback server, and only when explicitly enabled. */
function validateExternalDatabaseUrl(value) {
  if (process.env.PG_HARNESS_ALLOW_EXTERNAL !== "1") {
    throw new Error(
      "External DATABASE_URL is disabled. Use the embedded PostgreSQL default, or set PG_HARNESS_ALLOW_EXTERNAL=1 for a disposable local test database.",
    );
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("DATABASE_URL is invalid.");
  }
  // WHATWG URL keeps brackets on IPv6 literals: "::1" arrives as "[::1]"
  const allowedHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
  if (!allowedHosts.has(parsed.hostname)) {
    throw new Error("PostgreSQL test harness refuses non-loopback database hosts. Production and remote databases are forbidden.");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error("DATABASE_URL must use PostgreSQL.");
  }
  if (!parsed.pathname || parsed.pathname === "/") {
    throw new Error("DATABASE_URL must specify a database.");
  }
}

export async function startServer() {
  if (process.env.DATABASE_URL) {
    validateExternalDatabaseUrl(process.env.DATABASE_URL);
    adminUrl = process.env.DATABASE_URL;
    // the disposable external server needs the same API roles the embedded one gets
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    const version = (await client.query("show server_version")).rows[0].server_version;
    await client.query(`
      do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
        if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
      end $$;`);
    await client.end();
    return { url: adminUrl, version: `external PostgreSQL ${version} (validated loopback)` };
  }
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
  // close every owner connection created by freshDb() before dropping anything
  for (const client of harnessClients) {
    try {
      await client.end();
    } catch {
      // cleanup continues even if a connection is already closed
    }
  }
  harnessClients.clear();
  // drop only databases this harness created, never a pre-existing one
  if (adminUrl && createdDatabases.size > 0) {
    const admin = new pg.Client({ connectionString: adminUrl });
    try {
      await admin.connect();
      for (const name of createdDatabases) {
        try {
          await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
        } catch (error) {
          console.error(`[cleanup] failed to drop ${name}: ${error.message}`);
          process.exitCode = 1;
        }
      }
    } finally {
      await admin.end().catch(() => {});
    }
  }
  createdDatabases.clear();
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
/** Since 0135 new sellers start as 'pending'. The older suites exercise a live store, so by default the harness
 *  (test database only, never a migration) turns a freshly inserted pending seller into an active one.
 *  Suites that test the real signup behaviour pass { realSignup: true }. */
export async function freshDb(migrations = MIGRATIONS, { realSignup = false } = {}) {
  const name = `t${Date.now()}_${counter++}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${name} template template0 encoding 'UTF8' lc_collate 'C' lc_ctype 'C'`);
  createdDatabases.add(name);
  await admin.query(`alter database ${name} set search_path = "$user", public, extensions`);
  // the hosted project has a login role that PostgREST uses; mirror it so tests can act
  // from a real API session (session_user = authenticator) and not only from postgres
  await admin.query(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'authenticator') then
        create role authenticator login password 'authenticator' noinherit;
      end if;
    end $$;
    grant anon, authenticated, service_role to authenticator;`);
  await admin.end();
  const url = adminUrl.replace(/\/[^/]*$/, `/${name}`);
  const owner = new pg.Client({ connectionString: url });
  owner.on("error", () => {});
  await owner.connect();
  harnessClients.add(owner);
  await owner.query(AUTH_STUBS);
  for (const file of migrations) await owner.query(migrationSql(file));
  if (!realSignup && (await owner.query("select to_regclass('public.sellers') as t")).rows[0].t) {
    await owner.query(`
      create or replace function public.zz_test_activate_new_sellers() returns trigger language plpgsql as $$
      begin if new.status = 'pending' then new.status := 'active'; end if; return new; end; $$;
      drop trigger if exists zz_test_activate_new_sellers on public.sellers;
      create trigger zz_test_activate_new_sellers before insert on public.sellers
        for each row execute function public.zz_test_activate_new_sellers();`);
  }
  return { name, url, owner };
}

/** PostgREST in production logs in as authenticator and then runs SET ROLE authenticated.
 *  Since 0146 the admin gate checks session_user, so a test connection that keeps
 *  session_user = postgres is a direct session, not the API path. API clients therefore
 *  connect as authenticator, exactly like the hosted project. */
const gatewayCredentials = (url) => url.replace(/\/\/[^@]+@/, "//authenticator:authenticator@");

export async function connect(url) {
  const client = new pg.Client({ connectionString: gatewayCredentials(url) });
  // a server shutdown after the checks must not surface as an unhandled error event
  client.on("error", () => {});
  await client.connect();
  return client;
}

/** A direct session with full rights (session_user = postgres), for owner-level checks. */
export async function connectOwner(url) {
  const client = new pg.Client({ connectionString: url });
  client.on("error", () => {});
  await client.connect();
  return client;
}

/** Acts like PostgREST: switch role and set the JWT claims for this session. */
export async function actAs(client, who) {
  await client.query("reset role");
  if (who.role === "owner") return;
  // the hosted project creates the auth.sessions row at sign-in; a claims session_id must point at one
  if (who.sub && who.session) {
    await client.query("insert into auth.sessions (id, user_id) values ($1, $2) on conflict (id) do nothing", [who.session, who.sub]);
  }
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
