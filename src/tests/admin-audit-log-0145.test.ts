import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/0145_admin_audit_log_deleted_actor.sql", "utf8");
const original = readFileSync("supabase/migrations/0004_round2_hardening.sql", "utf8");

function body(fn: string, src: string): string {
  const start = src.indexOf(`create or replace function public.${fn}`);
  expect(start, `${fn} must be defined`).toBeGreaterThanOrEqual(0);
  const rest = src.slice(start);
  const end = rest.indexOf("$$;", rest.indexOf("$$") + 2);
  return rest.slice(0, end);
}

describe("migration 0145 (admin_audit_log shows the actor when the account is deleted)", () => {
  it("redefines admin_audit_log with the same signature and the same columns as 0004", () => {
    const next = body("admin_audit_log", sql);
    const orig = body("admin_audit_log", original);
    expect(next).toContain("public.admin_audit_log(p_limit integer default 200)");
    expect(next).toContain(
      "id bigint, action text, actor_email text, target_type text, target_id text,\n  details jsonb, created_at timestamptz",
    );
    expect(next).toContain("language plpgsql stable security definer set search_path = public, pg_temp");
    expect(next).toContain("from public.audit_log a");
    expect(next).toContain("order by a.created_at desc, a.id desc");
    expect(orig).toContain("public.admin_audit_log(p_limit integer default 200)");
  });

  it("keeps assert_admin_aal2() as the first statement and the limit unchanged", () => {
    const next = body("admin_audit_log", sql);
    const firstStmt = next.split("begin")[1].trim();
    expect(firstStmt.startsWith("perform public.assert_admin_aal2();")).toBe(true);
    expect(next).toContain("limit least(greatest(coalesce(p_limit, 200), 1), 500);");
  });

  it("resolves the actor as coalesce(seller email, user email, id fallback) and nothing else changes in the select", () => {
    const next = body("admin_audit_log", sql);
    expect(next).toContain("coalesce(s.email, u.email, 'actor · ' || left(a.actor_id::text, 8))");
    expect(next).toContain("left join public.sellers s on s.id = a.actor_id");
    expect(next).toContain("left join auth.users u on u.id = a.actor_id");
    // actor_id null -> all three coalesce branches are null, so the result
    // stays null; no literal is ever substituted for a missing actor.
    expect(next).not.toContain("'actor · ' || left(coalesce(");
  });

  it("changes no grant and no RLS: the file has no grant or revoke lines", () => {
    for (const line of sql.split("\n")) {
      expect(line, "0145 must not touch grants").not.toMatch(/^\s*(grant|revoke)\b/i);
    }
    expect(sql).not.toMatch(/create policy|alter table .* (enable|disable) row level security/i);
  });

  it("defines only admin_audit_log and records its own schema_migrations row", () => {
    expect(sql.match(/create or replace function public\./g)).toHaveLength(1);
    expect(sql).toContain("insert into public.schema_migrations (version, name) values");
    expect(sql).toContain("('0145', 'admin_audit_log_deleted_actor')");
  });
});
