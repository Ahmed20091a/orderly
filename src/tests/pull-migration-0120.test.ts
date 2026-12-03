import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/0120_pull_plan_status_resume_cursor.sql", "utf8");

describe("migration 0120 (plan status + resume cursor)", () => {
  it("widens the status check to include plan and keeps every older value", () => {
    expect(sql).toContain("check (last_status in ('ok', 'auth', 'error', 'limit', 'pii', 'plan'))");
  });
  it("reconnecting the same store keeps the cursor, a different store resets it", () => {
    expect(sql).toContain("lower(public.platform_pull.host) = lower(excluded.host) then public.platform_pull.since else now()");
    expect(sql).toContain("then public.platform_pull.since_id else 0");
  });
  it("keeps the old signature and service-role-only grants, deletes nothing", () => {
    expect(sql).toContain("save_platform_pull(p_seller uuid, p_platform text, p_host text, p_sealed text)");
    expect(sql).toContain("revoke all on function public.save_platform_pull(uuid, text, text, text) from public, anon, authenticated;");
    expect(sql).toContain("grant execute on function public.save_platform_pull(uuid, text, text, text) to service_role;");
    expect(sql).not.toMatch(/delete from|drop table|truncate/i);
  });
});

describe("migration 0122 (one write for both cursors)", () => {
  const s = readFileSync("supabase/migrations/0122_finish_pull_single_cursor_write.sql", "utf8");
  it("writes status, since and since_id in one update and keeps the old 4-argument call working", () => {
    expect(s).toContain("p_since_id bigint default null");
    expect(s.match(/update public\.platform_pull/g)).toHaveLength(1);
    expect(s).toContain("since_id = case when p_status = 'ok' and p_since_id is not null then greatest(since_id, p_since_id)");
    expect(s).not.toMatch(/delete from|truncate/i);
  });
});

describe("migration 0123 (direct platform_settings edits are audited)", () => {
  const s = readFileSync("supabase/migrations/0123_platform_settings_direct_change_audit.sql", "utf8");
  const probe = readFileSync("supabase/tests/settings_audit_live_probe.sql", "utf8");
  it("audits only changes made without an authenticated session, with no new audit action", () => {
    expect(s).toContain("if auth.uid() is not null then return new; end if;");
    expect(s).toContain("'settings.updated', null, 'platform_settings', 'platform'");
    expect(s).toContain("after insert or update on public.platform_settings");
    expect(s).not.toMatch(/create or replace function public\.audit_log_sanitize/i);
    expect(s).not.toMatch(/delete from|truncate|drop table/i);
  });
  it("is probed against the real database with asserted outcomes and a rollback", () => {
    expect(probe).toContain("raise exception 'FAIL");
    expect(probe.trim().split("\n").filter((l) => l === "rollback;")).toHaveLength(1);
  });
  it("the incident is recorded in the repo", () => {
    const log = readFileSync("docs/INCIDENT-LOG.md", "utf8");
    expect(log).toContain("50 -> 500 -> 50");
    expect(log).toContain("02:23:18");
    expect(log).toContain("04:14:43");
  });
});

describe("migration 0127 (failure reasons)", () => {
  const s = readFileSync("supabase/migrations/0127_pull_failure_reasons.sql", "utf8");
  it("only widens the status check and keeps every older value", () => {
    for (const v of ["ok", "auth", "error", "limit", "pii", "plan", "throttled", "unavailable", "network", "bad_response"]) expect(s).toContain(`'${v}'`);
    expect(s).not.toMatch(/delete from|truncate|drop table/i);
  });
});

describe("migration 0128 (database map comments)", () => {
  const s = readFileSync("supabase/migrations/0128_database_map_comments.sql", "utf8");
  it("is comments only and every comment names its group", () => {
    const lines = s.split("\n").filter((l) => l.trim() && !l.startsWith("--"));
    expect(lines.length).toBeGreaterThan(30);
    for (const l of lines) expect(l).toMatch(/^comment on (table|view) public\.\w+ is '\[\d-[A-Z-]+\] /);
  });
});

describe("migration 0129 (fk indexes round 2)", () => {
  const s = readFileSync("supabase/migrations/0129_fk_indexes_round2.sql", "utf8");
  it("indexes exactly the five uncovered foreign-key columns, idempotently", () => {
    const m = [...s.matchAll(/create index if not exists (\w+) on public\.(\w+) \((\w+)\);/g)];
    expect(m.map((x) => [x[1], x[2], x[3]])).toEqual([
      ["order_payments_seller_idx", "order_payments", "seller_id"],
      ["help_tickets_seller_idx", "help_tickets", "seller_id"],
      ["help_tickets_user_idx", "help_tickets", "user_id"],
      ["push_subscriptions_admin_user_idx", "push_subscriptions", "admin_user"],
      ["payment_exception_notifications_seller_idx", "payment_exception_notifications", "seller_id"],
    ]);
  });
});
