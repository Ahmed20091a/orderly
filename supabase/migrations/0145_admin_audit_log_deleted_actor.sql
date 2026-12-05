-- 0145: admin_audit_log shows the actor when the account is deleted.
--
-- Number: 0145 is the next number in this tree (latest here is 0144).
--
-- What: admin_audit_log (0004) resolves the actor display through public.sellers
-- only: `left join public.sellers s on s.id = a.actor_id`, returning s.email.
-- When the account is deleted the seller row is gone (sellers.id references
-- auth.users(id) on delete cascade), so the RPC returns null and /admin/audit
-- prints an empty line for that row. The audit writers (0144) record actor_id
-- only -- actor_email is forced to NULL on every insert by audit_log_sanitize --
-- and audit_log has no read policy for authenticated (0001), so the UI cannot
-- see the actor any other way: the fix has to live in this RPC.
--
-- This migration redefines admin_audit_log with the same signature and the same
-- columns; the only changes are the actor expression and one left join:
--   coalesce(s.email, u.email, 'actor · ' || left(a.actor_id::text, 8))
--   left join auth.users u on u.id = a.actor_id
-- Branches, in order:
--   * seller row exists -> the seller email (unchanged behaviour);
--   * seller row gone but the auth.users row still exists -> the user email;
--   * neither exists -> 'actor · ' + the first 8 characters of the id (the same
--     first-8 convention the audit page already uses for targetId).
-- If actor_id itself is null (the actor-less rows) the result stays null, as
-- now: coalesce of three nulls is null, nothing is invented in its place.
-- audit_log.actor_id has no foreign key, so deleting the account leaves the
-- audit row -- the RPC keeps showing the fallback for it. Audit rows still
-- store no email; the actor is resolved at read time only, as the 0004 comment
-- already states.
--
-- Scope: no UI change; no grant change (CREATE OR REPLACE keeps the existing
-- grants: execute to authenticated, revoked from public and anon); no RLS
-- change; assert_admin_aal2() stays the first statement; the limit is
-- unchanged. The function is SECURITY DEFINER, so reading auth.users needs no
-- new grant.
--
-- NOT applied to production. It is applied by Instinct after Ahmed's explicit
-- approval, then verified live and the evidence sent back (security item 10,
-- FIX-01: the admin-panel match).

create or replace function public.admin_audit_log(p_limit integer default 200)
returns table (
  id bigint, action text, actor_email text, target_type text, target_id text,
  details jsonb, created_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  return query
    select a.id, a.action, coalesce(s.email, u.email, 'actor · ' || left(a.actor_id::text, 8)), a.target_type, a.target_id, a.details, a.created_at
      from public.audit_log a
      left join public.sellers s on s.id = a.actor_id
      left join auth.users u on u.id = a.actor_id
     order by a.created_at desc, a.id desc
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

insert into public.schema_migrations (version, name) values
  ('0145', 'admin_audit_log_deleted_actor')
on conflict (version) do nothing;
