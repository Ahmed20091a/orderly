import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAllowedAuditEntry, sanitizeAuditDetails } from "@/lib/audit-details";

const sql = readFileSync("supabase/migrations/0119_auth_signin_audit.sql", "utf8");

describe("sign-in security-event audit (migration 0119, 27-point item 26)", () => {
  it("adds exactly one audit action with a fixed target shape", () => {
    expect(sql).toContain("'auth.signin'");
    expect(sql).toContain("new.target_type is not distinct from 'auth' and new.target_id is null");
  });
  it("the RPC validates inside the database and is service-role only", () => {
    expect(sql).toContain("create or replace function public.audit_auth_signin(p_outcome text, p_identity_hash text)");
    expect(sql).toContain("security definer set search_path = public, pg_temp");
    expect(sql).toContain("p_outcome not in ('failed', 'limited')");
    expect(sql).toContain("p_identity_hash !~ '^[0-9a-f]{64}$'");
    expect(sql).toContain("revoke all on function public.audit_auth_signin(text, text) from public, anon, authenticated");
    expect(sql).toContain("grant execute on function public.audit_auth_signin(text, text) to service_role");
  });
  it("the sanitizer accepts only outcome + identity_hash", () => {
    const hash = "a".repeat(64);
    expect(isAllowedAuditEntry("auth.signin", { outcome: "failed", identity_hash: hash })).toBe(true);
    expect(isAllowedAuditEntry("auth.signin", { outcome: "limited", identity_hash: hash })).toBe(true);
    expect(isAllowedAuditEntry("auth.signin", { outcome: "success", identity_hash: hash })).toBe(false);
    expect(isAllowedAuditEntry("auth.signin", { outcome: "failed", identity_hash: "not-a-hash" })).toBe(false);
    expect(isAllowedAuditEntry("auth.signin", { outcome: "failed", identity_hash: hash, email: "x@y.z" })).toBe(false);
    // house semantics: present keys are validated, an empty object is rejected; the RPC always writes both keys
    expect(isAllowedAuditEntry("auth.signin", {})).toBe(false);
    expect(sql).toContain("jsonb_build_object('outcome', p_outcome, 'identity_hash', p_identity_hash)");
    expect(sanitizeAuditDetails("auth.signin", { outcome: "failed", identity_hash: hash })).toEqual({ outcome: "failed", identity_hash: hash });
  });
  it("no email, IP or free text key is allowed", () => {
    const keys = sql.match(/new\.action = 'auth\.signin' and k = '([a-z_]+)'/g) ?? [];
    expect(keys.sort()).toEqual([
      "new.action = 'auth.signin' and k = 'identity_hash'",
      "new.action = 'auth.signin' and k = 'outcome'",
    ]);
  });
});
