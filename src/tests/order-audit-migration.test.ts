import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/0114_order_edit_audit.sql", "utf8");

describe("order edit/delete audit (migration 0114, source guards; the live check is the UI test recorded in the release manifest)", () => {
  it("is a security definer trigger with an empty search_path", () => {
    expect(sql).toMatch(/audit_order_change[\s\S]*security definer set search_path = ''/);
    expect(sql).toMatch(/after update or delete on public\.orders/);
  });
  it("never copies customer values: only field names are logged", () => {
    const body = sql.slice(sql.indexOf("create or replace function public.audit_order_change"));
    const builds = [...body.matchAll(/jsonb_build_object\(([^;]*?)\);/gs)].map((m) => m[1]);
    expect(builds.length).toBe(2);
    for (const b of builds) expect(b).not.toMatch(/customer_(name|phone|address)\s*[,)]/);
    expect(body).toContain("array_append(changed, 'customer_phone')");
  });
  it("only a signed-in actor's edit is logged", () => {
    expect(sql).toContain("if actor is not null and array_length(changed, 1) is not null then");
  });
  it("adds exactly the two actions to the sanitizer", () => {
    expect(sql).toContain("'order.deleted', 'order.edited'");
  });
});

const fix = readFileSync("supabase/migrations/0116_audit_order_change_fail_closed.sql", "utf8");
describe("round 40: a failed audit write aborts the order change (migration 0116)", () => {
  const body = fix.slice(fix.indexOf("create or replace function"));
  it("no exception handler swallows an audit failure", () => {
    expect(body).not.toMatch(/exception\s+when/i);
    expect(body).not.toMatch(/\bnull;\s*--/);
  });
  it("still writes the same two audit actions and keeps the pinned search_path", () => {
    expect(body).toContain("'order.deleted'");
    expect(body).toContain("'order.edited'");
    expect(body).toMatch(/security definer\s+set search_path = pg_catalog, public, pg_temp/);
  });
  it("the live failure test script exists and checks both an edit and a delete", () => {
    const t = readFileSync("scripts/audit-fail-closed-test.sql", "utf8");
    expect(t).toContain("forced_audit_failure");
    expect(t).toContain("update public.orders");
    expect(t).toContain("delete from public.orders");
    expect(t).toMatch(/rollback;\s*\\echo/);
  });
});
