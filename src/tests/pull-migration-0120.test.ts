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
