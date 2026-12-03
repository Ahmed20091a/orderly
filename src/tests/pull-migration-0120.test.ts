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
