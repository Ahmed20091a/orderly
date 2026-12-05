import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/0144_trusted_actor_all_audit_writers.sql", "utf8");

/** The 15 audit writers the security-10 survey found still reading raw auth.uid(). */
const WRITERS = [
  "audit_order_change",
  "orders_paid_cancel_audit",
  "orders_payment_transition_audit",
  "admin_verify_email_code",
  "admin_record_totp_signin",
  "admin_set_seller_status",
  "admin_set_seller_plan",
  "admin_revoke_seller_plan",
  "admin_review_payment_exception",
  "help_admin_reply",
  "help_admin_note",
  "help_admin_set_status",
  "help_admin_delete",
  "help_admin_end",
  "seller_mark_refund_state",
];

/** The 7 audit-log writers that record no actor; 0144 must not touch them. */
const NO_ACTOR_WRITERS = [
  "audit_auth_signin",
  "audit_google_rotation_failed",
  "audit_log_purge",
  "claim_first_admin",
  "admin_create_replacement",
  "help_staff_reply",
  "help_sweep",
];

function section(fn: string): string {
  const start = sql.indexOf(`create or replace function public.${fn}`);
  expect(start, `${fn} must be defined in 0144`).toBeGreaterThanOrEqual(0);
  const rest = sql.slice(start);
  // stop at the next function definition or at the next section header
  // ("-- N. ..."); the header comments name the helper and the kept auth.uid()
  // uses, so they must not leak into the body being asserted on.
  const nextFn = rest.indexOf("create or replace function public.", 10);
  const nextHeader = rest.search(/^-- \d+\. /m);
  const ends = [nextFn, nextHeader].filter((i) => i !== -1);
  return ends.length === 0 ? rest : rest.slice(0, Math.min(...ends));
}

describe("migration 0144 (one trusted actor for every audit writer)", () => {
  it("defines trusted_actor() with the gateway-only gate, stable, owner-only", () => {
    expect(sql).toContain("create or replace function public.trusted_actor()");
    expect(sql).toContain("select case when session_user = 'authenticator' then auth.uid() else null end;");
    expect(sql).toMatch(/language sql\s+stable/);
    expect(sql).toContain("set search_path = public, pg_temp");
    for (const line of sql.split("\n")) {
      if (/^\s*(grant|revoke)\b/i.test(line)) expect(line).not.toContain("trusted_actor");
    }
  });

  it("gives every one of the 15 writers the trusted actor in the actor position", () => {
    for (const fn of WRITERS) expect(section(fn)).toContain("public.trusted_actor()");
    expect(WRITERS).toHaveLength(15);
  });

  it("gates the actor only for the two sign-in writers (target stays the subject)", () => {
    for (const fn of ["admin_verify_email_code", "admin_record_totp_signin"]) {
      const body = section(fn);
      // Actor is trusted_actor(); target_id stays auth.uid()::text (the subject).
      // Gating the target too was the first draft and broke admin sign-in on a
      // direct session: audit_log_sanitize rejects a null admin target, so the
      // whole verify RPC errored (migration-order caught it). The actor is the
      // attribution; the target is the subject.
      const auditLine = body.split("\n").find((l) => l.includes("'admin.signed_in'"));
      expect(auditLine).toContain("'admin.signed_in', public.trusted_actor(), 'admin', auth.uid()::text");
      expect(auditLine?.match(/public\.trusted_actor\(\)/g)).toHaveLength(1);
    }
  });

  it("does not touch the other auth.uid() uses: session lookups, ownership, marks", () => {
    expect(section("admin_verify_email_code")).toContain("if auth.uid() is null");
    expect(section("admin_verify_email_code")).toContain("where user_id = auth.uid()");
    expect(section("admin_record_totp_signin")).toContain("values (v_sid, auth.uid(), 'totp')");
    expect(section("seller_mark_refund_state")).toContain("if auth.uid() is null");
    expect(section("seller_mark_refund_state")).toContain("o.seller_id = auth.uid()");
  });

  it("leaves no raw auth.uid() in the other twelve writers or in the settings trigger", () => {
    const plain = WRITERS.filter((fn) => !["admin_verify_email_code", "admin_record_totp_signin", "seller_mark_refund_state"].includes(fn));
    expect(plain).toHaveLength(12);
    for (const fn of plain) expect(section(fn)).not.toContain("auth.uid()");
    expect(section("platform_settings_direct_audit")).not.toContain("auth.uid()");
    expect(section("platform_settings_direct_audit")).toContain("who := public.trusted_actor();");
  });

  it("does not redefine the sanitizer, touch a table or a policy, or touch the no-actor writers", () => {
    expect(sql).not.toContain("create or replace function public.audit_log_sanitize");
    expect(sql).not.toMatch(/create table|create policy|alter table|drop table/i);
    for (const fn of NO_ACTOR_WRITERS) expect(sql).not.toContain(`create or replace function public.${fn}`);
  });

  it("records itself in schema_migrations and states the number collision", () => {
    expect(sql).toContain("('0144', 'trusted_actor_all_audit_writers')");
    expect(sql).toContain("0144 is the next number in THIS tree");
    expect(sql).toContain("whoever lands");
    expect(sql).toContain("renumbers");
  });

  it("states plainly that this is attribution, NOT authorization", () => {
    expect(sql).toContain("NOT authorization");
    expect(sql).toContain("assert_admin_aal2()");
    expect(sql).toContain("can still CALL admin RPCs");
    expect(sql).toContain("Both-direction safe");
  });

  it("leaves 0125 itself unchanged (the gate moves into the helper, the file is not edited)", () => {
    const old = readFileSync("supabase/migrations/0125_settings_audit_trusted_actor.sql", "utf8");
    expect(old).toContain("who := case when session_user = 'authenticator' then auth.uid() else null end;");
    expect(old).not.toContain("trusted_actor");
  });
});
