-- 0144: one trusted actor for every audit writer.
--
-- Number: 0144 is the next number in THIS tree (latest here is 0143). A payments-6
-- migration also holds the number 0144 in another uncommitted work copy; whoever lands
-- second renumbers (this file and its schema_migrations row, and the 0130 backfill row).
--
-- What: migration 0125 proved the idea for one writer -- the actor in an audit row is
-- taken from auth.uid() ONLY when session_user = 'authenticator', the login role
-- PostgREST uses for every API request, because the claims behind auth.uid() come from
-- a verified JWT on that path. A direct SQL session can set request.jwt.claim.sub
-- itself, so any writer that reads raw auth.uid() lets a direct session forge the
-- actor. The survey for security item 10 found 15 more such writers. This migration
-- gives them all the same gate through one shared helper, public.trusted_actor():
--   select case when session_user = 'authenticator' then auth.uid() else null end
-- session_user cannot be changed by a plain session (SET SESSION AUTHORIZATION needs
-- superuser), unlike the request.jwt.claim.* settings. A forged claim now yields an
-- unattributed row (actor null) instead of a row that names someone else; the audit
-- row itself is still written, so nothing goes unlogged. (One exception keeps the old
-- shape: audit_order_change logs order.edited only when the actor is not null, so a
-- direct-session edit writes no order.edited row, exactly as a claim-less direct edit
-- already did; order.deleted is still written with actor null.)
--
-- Practice / source: audit attribution from the authenticated session, never from
-- caller-supplied values -- the rule mature audit systems apply: the actor recorded
-- must be the identity the trusted authentication layer established for the session,
-- never a value the caller can set (cf. the 0125 comment and docs/INCIDENT-LOG.md).
-- Implemented here in Orderly's own idiom: one STABLE sql helper, function bodies
-- only, no new dependency, no new table or column, no change to audit_log_sanitize,
-- no change to any RLS policy. Least privilege: trusted_actor() is owner-only -- no
-- grant to anon, authenticated or service_role -- so no API role can call it to
-- launder an identity; it is only ever read inside SECURITY DEFINER audit writers.
-- Session separation is preserved: the gateway login (authenticator) is the only
-- session that can attribute; owner, psql, migration and SET ROLE sessions stay
-- unattributed, exactly as 0125 already did for settings.updated.
--
-- Attribution fix only, NOT authorization: this migration does NOT stop a direct
-- session from calling an admin RPC or writing an audit row. assert_admin_aal2() and
-- is_admin() still read claim-derived values (auth.uid(), auth.jwt()), so a direct
-- session with forged claims can still CALL admin RPCs, and a table-owner session can
-- still insert audit_log rows directly (the table has no authenticated policy and the
-- owner bypasses RLS). Fixing authorization (claim-independent admin checks) is a
-- separate item; this migration claims nothing about it.
--
-- Both-direction safe: function bodies only, no schema change, no change to
-- audit_log_sanitize, no RLS change, and no grant change except the revoke/grant
-- lines restated from each function's defining migration. Rollback: re-apply the
-- previous bodies (the defining migrations are named per function below).

-- 1. The shared gate. Defined FIRST: every writer below calls it. Owner-only
-- (no grants at all): no API role may call it directly, so it cannot be used to
-- launder an identity; it is only read inside SECURITY DEFINER writers, which run
-- as the owner. It must stay invoker-rights (not security definer): it has to see
-- the CALLER's session, and session_user is the same under either.
create or replace function public.trusted_actor()
returns uuid
language sql
stable
set search_path = public, pg_temp
as $$
  select case when session_user = 'authenticator' then auth.uid() else null end;
$$;

-- 2. audit_order_change (from 0116, the latest body; 0114 defined it first).
-- Only change: actor uuid := auth.uid() becomes public.trusted_actor(). That one
-- line fixes both audit inserts (order.deleted and order.edited).
create or replace function public.audit_order_change()
 returns trigger
 language plpgsql
 security definer
 set search_path = pg_catalog, public, pg_temp
as $function$
declare
  changed text[] := '{}';
  actor uuid := public.trusted_actor();
begin
  if tg_op = 'DELETE' then
    insert into public.audit_log (action, actor_id, target_type, target_id, details)
    values ('order.deleted', actor, 'order', old.id::text,
            jsonb_build_object('seller', old.seller_id::text, 'status', old.status, 'total', old.total));
    return old;
  end if;
  if new.customer_name is distinct from old.customer_name then changed := array_append(changed, 'customer_name'); end if;
  if new.customer_phone is distinct from old.customer_phone then changed := array_append(changed, 'customer_phone'); end if;
  if new.customer_address is distinct from old.customer_address then changed := array_append(changed, 'customer_address'); end if;
  if new.total is distinct from old.total then changed := array_append(changed, 'total'); end if;
  -- only a signed-in person's edit is an edit; the system's own total calculation when an order is created has no actor
  if actor is not null and array_length(changed, 1) is not null then
    insert into public.audit_log (action, actor_id, target_type, target_id, details)
    values ('order.edited', actor, 'order', new.id::text,
            jsonb_build_object('seller', new.seller_id::text, 'fields', to_jsonb(changed)));
  end if;
  return new;
end;
$function$;

-- 3. orders_paid_cancel_audit (from 0084). Only change: the actor position in the
-- audit insert. The role-claim scope check above it is untouched (separate concern:
-- it decides whether a row is written at all, not who it names). The
-- audit_log_sanitize copy in 0084 is NOT carried forward here.
create or replace function public.orders_paid_cancel_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'authenticated' then
    return new;
  end if;
  if new.status = 'cancelled' and old.status is distinct from 'cancelled'
     and old.payment_status in ('paid', 'refunded') then
    insert into public.audit_log (action, actor_id, target_type, target_id, details)
    values ('order.paid_cancelled', public.trusted_actor(), 'order', old.id::text,
            jsonb_build_object('from_status', old.status,
                               'payment_status', old.payment_status)
            || case when new.notes is distinct from old.notes and nullif(btrim(coalesce(new.notes, '')), '') is not null
                    then jsonb_build_object('note', left(btrim(new.notes), 200))
                    else '{}'::jsonb end);
  end if;
  return new;
end $$;

drop trigger if exists orders_paid_cancel_audit on public.orders;
create trigger orders_paid_cancel_audit after update on public.orders
  for each row execute function public.orders_paid_cancel_audit();

-- 4. orders_payment_transition_audit (from 0107). Only change: the actor position
-- in the audit insert. The audit_log_sanitize copy in 0107 is NOT carried forward.
create or replace function public.orders_payment_transition_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'authenticated' then
    return new;
  end if;
  if new.payment_status is distinct from old.payment_status then
    insert into public.audit_log (action, actor_id, target_type, target_id, details)
    values ('order.payment_transition', public.trusted_actor(), 'order', old.id::text,
            jsonb_build_object('from_payment', old.payment_status, 'to_payment', new.payment_status));
  end if;
  return new;
end $$;
revoke all on function public.orders_payment_transition_audit() from public, anon, authenticated;

drop trigger if exists orders_payment_transition_audit on public.orders;
create trigger orders_payment_transition_audit
  after update of payment_status on public.orders
  for each row execute function public.orders_payment_transition_audit();

-- 5. admin_verify_email_code (from 0040). Only change: the audit insert uses
-- public.trusted_actor() for the ACTOR position only. target_id stays
-- auth.uid()::text: it names the SUBJECT of the event (the admin signing in),
-- and gating it would make the row fail audit_log_sanitize on a direct session
-- (an admin target must match the uuid pattern) and break the sign-in RPC
-- itself, which must still work. The actor is the attribution; the target is
-- the subject. (First draft gated both positions; the local test:db run caught
-- it: migration-order sign-in failed with audit_target_rejected. Fixed here.)
-- The session lookup (where user_id = auth.uid()) and the
-- not-authenticated check stay on raw auth.uid(): they identify the caller's own
-- session, they do not attribute an audit row. The audit_log_sanitize copy in
-- 0040 is NOT carried forward here.
create or replace function public.admin_verify_email_code(p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.admin_email_codes%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  select * into c from public.admin_email_codes
    where user_id = auth.uid() and session_id = public.admin_session_id() for update;
  if not found or c.verified_at is not null then return 'no_code'; end if;
  if c.expires_at < now() then return 'expired'; end if;
  if c.attempts >= 5 then return 'locked'; end if;
  if sha256(convert_to(c.code_hash, 'utf8')) = sha256(convert_to(p_hash, 'utf8')) then
    update public.admin_email_codes set verified_at = now(), attempts = attempts + 1
      where user_id = c.user_id and session_id = c.session_id;
    insert into public.audit_log (action, actor_id, target_type, target_id, details)
      values ('admin.signed_in', public.trusted_actor(), 'admin', auth.uid()::text, '{"method":"email_code"}'::jsonb);
    return 'ok';
  end if;
  update public.admin_email_codes set attempts = attempts + 1 where user_id = c.user_id and session_id = c.session_id;
  return 'wrong';
end;
$$;
revoke all on function public.admin_verify_email_code(text) from public, anon;
grant execute on function public.admin_verify_email_code(text) to authenticated;

-- 6. admin_record_totp_signin (from 0142). Only change: the audit insert uses
-- public.trusted_actor() for the ACTOR position only. target_id stays
-- auth.uid()::text (the subject, same reason as in 5 above: a gated target would
-- fail audit_log_sanitize on a direct session and break the sign-in RPC).
-- The admin_signin_marks insert stays on raw auth.uid(): the mark
-- records which user owns the session, it does not attribute an audit row. The
-- admin_signin_marks table and the audit_log_sanitize copy in 0142 are NOT carried
-- forward here.
create or replace function public.admin_record_totp_signin() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sid uuid := public.admin_session_id();
  v_inserted boolean;
begin
  perform public.assert_admin_aal2();  -- session + admin checks; an enrolled admin at aal1 is refused here
  -- Only a token that actually reached aal2 is an authenticator sign-in. With the switch off
  -- (break-glass) an emailed code can pass assert_admin_aal2 while the token stays aal1; that is
  -- the email row's job, not this one, so nothing is written.
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    return 'not_totp';
  end if;
  insert into public.admin_signin_marks (session_id, user_id, method)
    values (v_sid, auth.uid(), 'totp')
    on conflict (session_id) do nothing;
  v_inserted := found;
  if not v_inserted then
    return 'already';
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
    values ('admin.signed_in', public.trusted_actor(), 'admin', auth.uid()::text, '{"method":"totp"}'::jsonb);
  return 'ok';
end $$;
revoke all on function public.admin_record_totp_signin() from public, anon;
grant execute on function public.admin_record_totp_signin() to authenticated;

-- 7. admin_set_seller_status (from 0135). Only change: the actor position in the
-- audit insert. 0135 carries no revoke/grant lines for this function (its grants
-- come from 0003 and are untouched by CREATE OR REPLACE), so none are restated
-- here. The rest of 0135 (constraint, policies, seller_is_active,
-- handle_new_user, complete_google_profile) is NOT carried forward.
create or replace function public.admin_set_seller_status(p_seller_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.assert_admin_aal2();
  if p_status not in ('active', 'pending', 'suspended') then
    raise exception 'invalid_status';
  end if;
  update public.sellers set status = p_status, updated_at = now() where id = p_seller_id;
  if not found then
    raise exception 'seller_not_found';
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller.status_changed', public.trusted_actor(), 'seller', p_seller_id::text,
          jsonb_build_object('status', p_status));
end;
$fn$;

-- 8. admin_set_seller_plan (from 0105). Only change: the actor position in the
-- audit insert. The seller_plans table, seller_monthly_order_limit, my_plan,
-- orders_before_insert, orders_before_reopen, admin_list_sellers and the
-- audit_log_sanitize copy in 0105 are NOT carried forward here.
create or replace function public.admin_set_seller_plan(p_seller uuid, p_monthly_limit integer, p_expires_at timestamptz, p_note text default '')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  if not exists (select 1 from public.sellers s where s.id = p_seller) then raise exception 'seller_not_found'; end if;
  if p_monthly_limit is null or p_monthly_limit < 1 or p_monthly_limit > 100000 then raise exception 'invalid_plan'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'invalid_plan_expiry'; end if;
  insert into public.seller_plans (seller_id, monthly_limit, expires_at, note, updated_at)
  values (p_seller, p_monthly_limit, p_expires_at, left(coalesce(p_note, ''), 200), now())
  on conflict (seller_id) do update
    set monthly_limit = excluded.monthly_limit,
        expires_at = excluded.expires_at,
        note = excluded.note,
        updated_at = now();
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller_plan.activated', public.trusted_actor(), 'sellers', p_seller::text,
          jsonb_build_object('monthly_limit', p_monthly_limit, 'expires_at', p_expires_at));
end;
$$;

-- 9. admin_revoke_seller_plan (from 0105). Only change: the actor position in the
-- audit insert.
create or replace function public.admin_revoke_seller_plan(p_seller uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  delete from public.seller_plans where seller_id = p_seller;
  if not found then raise exception 'plan_not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller_plan.revoked', public.trusted_actor(), 'sellers', p_seller::text, jsonb_build_object('revoked', true));
end;
$$;
revoke all on function public.admin_set_seller_plan(uuid, integer, timestamptz, text) from public, anon, authenticated;
revoke all on function public.admin_revoke_seller_plan(uuid) from public, anon, authenticated;
grant execute on function public.admin_set_seller_plan(uuid, integer, timestamptz, text) to authenticated;
grant execute on function public.admin_revoke_seller_plan(uuid) to authenticated;

-- 10. admin_review_payment_exception (from 0081, the latest body; 0070 defined it
-- first). Only change: the actor position in the audit insert. 0081 carries no
-- revoke/grant lines for this function (its grants come from 0070 and are
-- untouched by CREATE OR REPLACE), so none are restated here. The
-- admin_payment_exceptions function in 0081 is NOT carried forward.
create or replace function public.admin_review_payment_exception(p_id uuid, p_state text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_state, '') not in ('refund_requested', 'refunded', 'kept') then raise exception 'invalid_state'; end if;
  update public.order_payments set review_state = p_state, reviewed_at = now()
    where id = p_id and outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch');
  if not found then raise exception 'not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('payment.exception_reviewed', public.trusted_actor(), 'order_payment', p_id::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end;
$function$;

-- 11. help_admin_reply (from 0085, the latest body; 0050/0052/0069 defined it
-- first). Only change: the actor position in the audit insert. The transfer
-- check line from 0085 is kept. The rest of 0085 (help_touch_ticket,
-- help_insert_transfer_if_renamed, help_staff_reply, help_admin_end's 0085 copy)
-- is NOT carried forward here.
create or replace function public.help_admin_reply(p_ticket uuid, p_body text, p_label text default null, p_author text default 'admin')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_body text := btrim(coalesce(p_body, '')); v_author text := coalesce(p_author, 'admin');
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if v_author not in ('admin', 'assistant') then raise exception 'invalid_author'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  perform public.help_insert_transfer_if_renamed(p_ticket, nullif(left(btrim(coalesce(p_label, '')), 60), ''));
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, v_author, nullif(left(btrim(coalesce(p_label, '')), 60), ''), v_body);
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.admin_reply', public.trusted_actor(), 'help_ticket', p_ticket::text, jsonb_build_object('author', v_author));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.help_admin_reply(uuid, text, text, text) from public, anon;
grant execute on function public.help_admin_reply(uuid, text, text, text) to authenticated;

-- 12. help_admin_note (from 0069). Only change: the actor position in the audit
-- insert. The audit_log_sanitize copy in 0069 is NOT carried forward here.
create or replace function public.help_admin_note(p_ticket uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, body) values (p_ticket, 'note', v_body);
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.admin_note', public.trusted_actor(), 'help_ticket', p_ticket::text, jsonb_build_object('length', char_length(v_body)));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.help_admin_note(uuid, text) from public, anon;
grant execute on function public.help_admin_note(uuid, text) to authenticated;

-- 13. help_admin_set_status (from 0069). Only change: the actor position in the
-- audit insert.
create or replace function public.help_admin_set_status(p_ticket uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_status, '') not in ('waiting_support', 'answered', 'closed') then raise exception 'invalid_status'; end if;
  update public.help_tickets set status = p_status, updated_at = now() where id = p_ticket;
  if not found then raise exception 'not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.ticket_status', public.trusted_actor(), 'help_ticket', p_ticket::text, jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.help_admin_set_status(uuid, text) from public, anon;
grant execute on function public.help_admin_set_status(uuid, text) to authenticated;

-- 14. help_admin_delete (from 0060). Only change: the actor position in the audit
-- insert. The audit_log_sanitize copy in 0060 is NOT carried forward here.
create or replace function public.help_admin_delete(p_ticket uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text;
  v_messages bigint;
begin
  perform public.assert_admin_aal2();
  select t.name, (select count(*) from public.help_messages m where m.ticket_id = t.id)
    into v_name, v_messages
  from public.help_tickets t where t.id = p_ticket;
  if not found then raise exception 'not_found'; end if;
  delete from public.help_tickets where id = p_ticket;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help_ticket.deleted', public.trusted_actor(), 'help_tickets', p_ticket::text,
          jsonb_build_object('name', left(coalesce(v_name, ''), 80), 'messages', v_messages));
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_admin_delete(uuid) from public, anon;
grant execute on function public.help_admin_delete(uuid) to authenticated;

-- 15. help_admin_end (from 0106, the latest body; 0085 defined it first). Only
-- change: the actor position in the audit insert. 0106 carries no revoke/grant
-- lines for this function (its grants come from 0085 and are untouched by CREATE
-- OR REPLACE), so none are restated here. The audit_log_sanitize copy in 0106 is
-- NOT carried forward.
create or replace function public.help_admin_end(p_ticket uuid, p_text text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_name text;
  v_messages bigint;
begin
  perform public.assert_admin_aal2();
  if char_length(v_text) < 1 or char_length(v_text) > 200 then raise exception 'invalid_body'; end if;
  select t.name, (select count(*) from public.help_messages m where m.ticket_id = t.id)
    into v_name, v_messages
  from public.help_tickets t where t.id = p_ticket and t.status <> 'closed';
  if not found then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, 'system', null, v_text);
  delete from public.help_tickets where id = p_ticket;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help_ticket.deleted', public.trusted_actor(), 'help_tickets', p_ticket::text,
          jsonb_build_object('name', left(coalesce(v_name, ''), 80), 'messages', v_messages + 1, 'final', v_text));
  return jsonb_build_object('ok', true);
end;
$function$;

-- 16. seller_mark_refund_state (from 0110, the latest body; 0108 defined it
-- first). Only change: the actor position in the audit insert. The
-- not-authenticated check and the ownership check stay on raw auth.uid(): they
-- identify the caller's own session, they do not attribute an audit row.
create or replace function public.seller_mark_refund_state(p_order uuid, p_state text, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.order_refunds%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_state is null or p_state not in ('completed', 'failed') then raise exception 'invalid_refund_state'; end if;
  -- ownership first: an order that is not yours looks the same whether it exists or not
  if not exists (select 1 from public.orders o where o.id = p_order and o.seller_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  select * into r from public.order_refunds where order_id = p_order for update;
  if not found then raise exception 'refund_not_found'; end if;
  if r.state <> 'pending' then raise exception 'refund_state_final'; end if;
  update public.order_refunds
    set state = p_state,
        reason = case when nullif(btrim(coalesce(p_reason, '')), '') is not null then left(btrim(p_reason), 200) else reason end,
        updated_at = now()
  where order_id = p_order;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('order.refund_state', public.trusted_actor(), 'order', p_order::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.seller_mark_refund_state(uuid, text, text) from public, anon;
grant execute on function public.seller_mark_refund_state(uuid, text, text) to authenticated;

-- 17. platform_settings_direct_audit (from 0125). Behaviour identical, single
-- source of truth: the inline gate becomes one trusted_actor() call.
create or replace function public.platform_settings_direct_audit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lim integer;
  mm boolean;
  who uuid;
begin
  who := public.trusted_actor();
  if tg_op = 'DELETE' then
    if old.key <> 'platform' then return old; end if;
    lim := public.free_plan_limit();
    mm := false;
  else
    if new.key <> 'platform' then return new; end if;
    lim := (new.value ->> 'freePlanMonthlyOrders')::integer;
    mm := coalesce((new.value ->> 'maintenanceMode')::boolean, false);
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('settings.updated', who, 'platform_settings', 'platform',
          jsonb_build_object('freePlanMonthlyOrders', lim, 'maintenanceMode', mm));
  return coalesce(new, old);
end $$;
revoke all on function public.platform_settings_direct_audit() from public, anon, authenticated;

insert into public.schema_migrations (version, name) values
  ('0144', 'trusted_actor_all_audit_writers')
on conflict (version) do nothing;
