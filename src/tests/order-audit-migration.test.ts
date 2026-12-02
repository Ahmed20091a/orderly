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
  it("only a signed-in actor's edit is logged, and an audit failure never blocks the seller", () => {
    expect(sql).toContain("if actor is not null and array_length(changed, 1) is not null then");
    expect(sql).toMatch(/exception when others then\s*null;/);
  });
  it("adds exactly the two actions to the sanitizer", () => {
    expect(sql).toContain("'order.deleted', 'order.edited'");
  });
});
