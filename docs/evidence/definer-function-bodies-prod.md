# SECURITY DEFINER / admin function bodies (prod, dumped 2026-12-03 18:28 EET)

Verbatim pg_get_functiondef for admin_*, help_admin_*, review_order, seller_mark_refund_state, update_order_details, set_store, set_gateway_enabled.

```sql
-- admin_access()
CREATE OR REPLACE FUNCTION public.admin_access()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'admin', public.is_admin(),
    'aal', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' or public.admin_email_verified() then 'aal2' else 'aal1' end,
    'method', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then 'totp' when public.admin_email_verified() then 'email' else 'none' end,
    'jwt_aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'totp_enforced', coalesce((select s.require_totp from public.admin_security s where s.id), false),
    'totp_enrolled', exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.factor_type = 'totp' and f.status = 'verified')
  );
$function$


-- admin_audit_log(p_limit integer)
CREATE OR REPLACE FUNCTION public.admin_audit_log(p_limit integer DEFAULT 200)
 RETURNS TABLE(id bigint, action text, actor_email text, target_type text, target_id text, details jsonb, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  return query
    select a.id, a.action, s.email, a.target_type, a.target_id, a.details, a.created_at
      from public.audit_log a
      left join public.sellers s on s.id = a.actor_id
     order by a.created_at desc, a.id desc
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$function$


-- admin_create_replacement(p_code text, p_reason text)
CREATE OR REPLACE FUNCTION public.admin_create_replacement(p_code text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_orig public.orders;
  v_count integer;
  v_id uuid;
  v_public text;
begin
  perform public.assert_admin_aal2();
  if v_reason not in ('wrong_order', 'wrong_tracking', 'damaged', 'other') then raise exception 'invalid_reason'; end if;
  if v_code !~ '^[0-9a-f]{8,48}$' then raise exception 'invalid_code'; end if;
  select count(*) into v_count from public.orders where public_id like v_code || '%';
  if v_count = 0 then raise exception 'order_not_found'; end if;
  if v_count > 1 then raise exception 'code_too_short'; end if;
  select * into v_orig from public.orders where public_id like v_code || '%';
  if v_orig.replacement_of is not null then raise exception 'already_replacement'; end if;
  if coalesce(v_orig.review_status, 'accepted') <> 'accepted' then raise exception 'order_not_accepted'; end if;
  if exists (select 1 from public.orders o where o.replacement_of = v_orig.id) then raise exception 'already_replaced'; end if;

  insert into public.orders (
    seller_id, customer_name, customer_phone, customer_address, channel, notes,
    status, payment_status, payment_method, delivery_status, total,
    source, review_status, customer_user_id, governorate, shipping_fee, discount, coupon_code,
    replacement_of, replacement_reason
  ) values (
    v_orig.seller_id, v_orig.customer_name, v_orig.customer_phone, v_orig.customer_address, v_orig.channel,
    'بديل مجاني للطلب ' || left(v_orig.public_id, 8) || '. السبب: ' || v_reason,
    'new', 'paid', 'other', 'pending', 0,
    'replacement', 'accepted', v_orig.customer_user_id, v_orig.governorate, 0, 0, null,
    v_orig.id, v_reason
  ) returning id, public_id into v_id, v_public;

  -- Free means every line is free too: the orders total is recomputed from the items,
  -- so the lines go in at price 0 and the total stays 0.
  insert into public.order_items (order_id, name, quantity, price, position)
  select v_id, i.name, i.quantity, 0, i.position
    from public.order_items i where i.order_id = v_orig.id;

  insert into public.audit_log (action, target_type, target_id, details)
  values ('order.replacement_created', 'order', v_id,
          jsonb_build_object('reason', v_reason, 'original', left(v_orig.public_id, 8)));

  return jsonb_build_object('publicId', v_public);
end $function$


-- admin_drop_push_subscription(p_endpoint text)
CREATE OR REPLACE FUNCTION public.admin_drop_push_subscription(p_endpoint text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  delete from public.push_subscriptions where endpoint = p_endpoint and admin_user = auth.uid();
end;
$function$


-- admin_email_verified()
CREATE OR REPLACE FUNCTION public.admin_email_verified()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.admin_email_codes c
    where c.user_id = auth.uid()
      and c.session_id = public.admin_session_id()
      and c.verified_at is not null
      and c.verified_at > now() - interval '12 hours'
  );
$function$


-- admin_get_settings()
CREATE OR REPLACE FUNCTION public.admin_get_settings()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  return coalesce((select value from public.platform_settings where key = 'platform'), '{}'::jsonb);
end;
$function$


-- admin_issue_email_code(p_hash text)
CREATE OR REPLACE FUNCTION public.admin_issue_email_code(p_hash text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  sid uuid := public.admin_session_id();
  last_at timestamptz;
  recent int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if sid is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_request'; end if;
  perform pg_advisory_xact_lock(hashtext('orderly:admin_code'), hashtext(auth.uid()::text));
  select max(created_at), count(*) into last_at, recent
    from public.admin_email_code_log where user_id = auth.uid() and created_at > now() - interval '1 hour';
  if last_at is not null and last_at > now() - interval '45 seconds' then return 'too_soon'; end if;
  if recent >= 6 then return 'too_many'; end if;
  insert into public.admin_email_code_log (user_id) values (auth.uid());
  insert into public.admin_email_codes (user_id, session_id, code_hash, expires_at, attempts, verified_at)
  values (auth.uid(), sid, p_hash, now() + interval '10 minutes', 0, null)
  on conflict (user_id, session_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, verified_at = null, created_at = now();
  delete from public.admin_email_codes where expires_at < now() - interval '1 day' and verified_at is null;
  return 'ok';
end;
$function$


-- admin_list_feedback()
CREATE OR REPLACE FUNCTION public.admin_list_feedback()
 RETURNS TABLE(id uuid, created_at timestamp with time zone, body text, rating smallint, kind text, name text, store_slug text, read_at timestamp with time zone, archived_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  return query select f.id, f.created_at, f.body, f.rating, f.kind, f.name, f.store_slug, f.read_at, f.archived_at
    from public.feedback f order by f.created_at desc limit 500;
end $function$


-- admin_list_sellers()
CREATE OR REPLACE FUNCTION public.admin_list_sellers()
 RETURNS TABLE(id uuid, store_name text, owner_name text, email text, phone text, status text, created_at timestamp with time zone, orders_count bigint, last_order_at timestamp with time zone, plan text, plan_limit integer, plan_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  return query
    select s.id, s.store_name, s.owner_name, s.email, s.phone, s.status, s.created_at,
           count(o.id), max(o.created_at),
           case when sp.seller_id is not null and (sp.expires_at is null or sp.expires_at > now())
                then 'paid' else 'free' end,
           sp.monthly_limit, sp.expires_at
      from public.sellers s
      left join public.orders o on o.seller_id = s.id
      left join public.seller_plans sp on sp.seller_id = s.id
     group by s.id, sp.seller_id, sp.monthly_limit, sp.expires_at
     order by s.created_at desc;
end;
$function$


-- admin_lookup_order(p_code text)
CREATE OR REPLACE FUNCTION public.admin_lookup_order(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_order public.orders;
  v_count integer;
  v_replacement_id uuid;
  v_replacement_public text;
begin
  perform public.assert_admin_aal2();
  if v_code !~ '^[0-9a-f]{8,48}$' then raise exception 'invalid_code'; end if;
  select count(*) into v_count from public.orders where public_id like v_code || '%';
  if v_count = 0 then raise exception 'order_not_found'; end if;
  if v_count > 1 then raise exception 'code_too_short'; end if;
  select * into v_order from public.orders where public_id like v_code || '%';
  select o.id, o.public_id into v_replacement_id, v_replacement_public
    from public.orders o where o.replacement_of = v_order.id;
  return jsonb_build_object(
    'publicId', v_order.public_id,
    'storeName', (select s.store_name from public.sellers s where s.id = v_order.seller_id),
    'customerName', v_order.customer_name,
    'total', v_order.total,
    'status', v_order.status,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity) order by i.position)
        from public.order_items i where i.order_id = v_order.id
    ), '[]'::jsonb),
    'replacedBy', v_replacement_public,
    'isReplacement', v_order.replacement_of is not null
  );
end $function$


-- admin_payment_exceptions()
CREATE OR REPLACE FUNCTION public.admin_payment_exceptions()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'outcome', p.outcome, 'state', p.review_state, 'amount_cents', p.amount_cents,
      'expected_cents', round(o.total * 100)::bigint, 'order_ref', left(o.public_id, 12), 'seller_id', p.seller_id,
      'gateway', p.gateway, 'txn', p.provider_txn, 'paymob_order_id', p.paymob_order_id, 'integration_id', p.integration_id,
      'created_at', p.created_at) order by p.created_at desc)
    from public.order_payments p join public.orders o on o.id = p.order_id
    where p.outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch')), '[]'::jsonb);
end;
$function$


-- admin_review_payment_exception(p_id uuid, p_state text)
CREATE OR REPLACE FUNCTION public.admin_review_payment_exception(p_id uuid, p_state text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_state, '') not in ('refund_requested', 'refunded', 'kept') then raise exception 'invalid_state'; end if;
  update public.order_payments set review_state = p_state, reviewed_at = now()
    where id = p_id and outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch');
  if not found then raise exception 'not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('payment.exception_reviewed', auth.uid(), 'order_payment', p_id::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end;
$function$


-- admin_revoke_seller_plan(p_seller uuid)
CREATE OR REPLACE FUNCTION public.admin_revoke_seller_plan(p_seller uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  delete from public.seller_plans where seller_id = p_seller;
  if not found then raise exception 'plan_not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller_plan.revoked', auth.uid(), 'sellers', p_seller::text, jsonb_build_object('revoked', true));
end;
$function$


-- admin_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
CREATE OR REPLACE FUNCTION public.admin_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_endpoint, '') !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/'
     or char_length(p_endpoint) > 500
     or char_length(coalesce(p_p256dh, '')) < 10 or char_length(coalesce(p_auth, '')) < 8 then
    raise exception 'invalid_subscription';
  end if;
  insert into public.push_subscriptions (endpoint, admin_user, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth
    where public.push_subscriptions.admin_user = auth.uid();
  if not found then
    raise exception 'endpoint_taken';
  end if;
end $function$


-- admin_session_id()
CREATE OR REPLACE FUNCTION public.admin_session_id()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return nullif(auth.jwt() ->> 'session_id', '')::uuid;
exception when others then
  return null;
end;
$function$


-- admin_set_feedback_state(p_id uuid, p_action text)
CREATE OR REPLACE FUNCTION public.admin_set_feedback_state(p_id uuid, p_action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  if p_action = 'read' then update public.feedback set read_at = now() where id = p_id and read_at is null;
  elsif p_action = 'unread' then update public.feedback set read_at = null where id = p_id;
  elsif p_action = 'archive' then update public.feedback set archived_at = now() where id = p_id and archived_at is null;
  elsif p_action = 'unarchive' then update public.feedback set archived_at = null where id = p_id;
  else raise exception 'bad action';
  end if;
end $function$


-- admin_set_seller_plan(p_seller uuid, p_monthly_limit integer, p_expires_at timestamp with time zone, p_note text)
CREATE OR REPLACE FUNCTION public.admin_set_seller_plan(p_seller uuid, p_monthly_limit integer, p_expires_at timestamp with time zone, p_note text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  values ('seller_plan.activated', auth.uid(), 'sellers', p_seller::text,
          jsonb_build_object('monthly_limit', p_monthly_limit, 'expires_at', p_expires_at));
end;
$function$


-- admin_set_seller_status(p_seller_id uuid, p_status text)
CREATE OR REPLACE FUNCTION public.admin_set_seller_status(p_seller_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  if p_status not in ('active', 'suspended') then
    raise exception 'invalid_status';
  end if;
  update public.sellers set status = p_status, updated_at = now() where id = p_seller_id;
  if not found then
    raise exception 'seller_not_found';
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller.status_changed', auth.uid(), 'seller', p_seller_id::text,
          jsonb_build_object('status', p_status));
end;
$function$


-- admin_stats()
CREATE OR REPLACE FUNCTION public.admin_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
begin
  perform public.assert_admin_aal2();
  return jsonb_build_object(
    'sellers', jsonb_build_object(
      'total', (select count(*) from public.sellers),
      'active', (select count(*) from public.sellers where status = 'active'),
      'suspended', (select count(*) from public.sellers where status = 'suspended')
    ),
    'orders', jsonb_build_object(
      'total', (select count(*) from public.orders),
      'thisMonth', (select count(*) from public.orders where created_at >= month_start),
      'byStatus', coalesce((
        select jsonb_object_agg(status, n)
          from (select status, count(*) as n from public.orders group by status) s
      ), '{}'::jsonb)
    )
  );
end;
$function$


-- admin_totp_enrolled()
CREATE OR REPLACE FUNCTION public.admin_totp_enrolled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- scoped to the admin user ids: a verified TOTP factor belonging to a row in public.admins
  select exists (
    select 1
      from auth.mfa_factors f
      join public.admins a on a.user_id = f.user_id
     where f.factor_type = 'totp' and f.status = 'verified'
  );
$function$


-- admin_totp_required()
CREATE OR REPLACE FUNCTION public.admin_totp_required()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select s.require_totp from public.admin_security s where s.id), false)
     and exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$function$


-- admin_update_settings(p_settings jsonb)
CREATE OR REPLACE FUNCTION public.admin_update_settings(p_settings jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  limit_value integer;
  clean jsonb;
  cur jsonb;
  v_name text;
  v_welcome text;
begin
  perform public.assert_admin_aal2();
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'invalid_settings';
  end if;
  if jsonb_typeof(p_settings -> 'freePlanMonthlyOrders') is distinct from 'number'
     or (p_settings ->> 'freePlanMonthlyOrders') !~ '^[0-9]{1,5}$' then
    raise exception 'invalid_settings';
  end if;
  limit_value := (p_settings ->> 'freePlanMonthlyOrders')::integer;
  if limit_value < public.free_plan_limit_min() or limit_value > public.free_plan_limit_max() then
    raise exception 'invalid_settings';
  end if;
  select value into cur from public.platform_settings where key = 'platform';
  if p_settings ? 'supportAgentName' then
    v_name := left(btrim(regexp_replace(coalesce(p_settings ->> 'supportAgentName', ''), '[[:cntrl:]<>]', '', 'g')), 30);
  else
    v_name := coalesce(cur ->> 'supportAgentName', '');
  end if;
  if p_settings ? 'supportWelcome' then
    v_welcome := left(btrim(regexp_replace(coalesce(p_settings ->> 'supportWelcome', ''), '[[:cntrl:]<>]', '', 'g')), 300);
  else
    v_welcome := coalesce(cur ->> 'supportWelcome', '');
  end if;
  clean := jsonb_build_object(
    'platformName', left(coalesce(nullif(btrim(p_settings ->> 'platformName'), ''), 'Orderly'), 60),
    'freePlanMonthlyOrders', limit_value,
    'supportWhatsapp', left(regexp_replace(coalesce(p_settings ->> 'supportWhatsapp', ''), '[^0-9+]', '', 'g'), 20),
    'maintenanceMode', coalesce((p_settings ->> 'maintenanceMode')::boolean, false),
    'supportAgentName', v_name,
    'supportWelcome', v_welcome
  );
  insert into public.platform_settings (key, value, updated_at)
  values ('platform', clean, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$function$


-- admin_verify_email_code(p_hash text)
CREATE OR REPLACE FUNCTION public.admin_verify_email_code(p_hash text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      values ('admin.signed_in', auth.uid(), 'admin', auth.uid()::text, '{"method":"email_code"}'::jsonb);
    return 'ok';
  end if;
  update public.admin_email_codes set attempts = attempts + 1 where user_id = c.user_id and session_id = c.session_id;
  return 'wrong';
end;
$function$


-- help_admin_delete(p_ticket uuid)
CREATE OR REPLACE FUNCTION public.help_admin_delete(p_ticket uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  values ('help_ticket.deleted', auth.uid(), 'help_tickets', p_ticket::text,
          jsonb_build_object('name', left(coalesce(v_name, ''), 80), 'messages', v_messages));
  return jsonb_build_object('ok', true);
end;
$function$


-- help_admin_end(p_ticket uuid, p_text text)
CREATE OR REPLACE FUNCTION public.help_admin_end(p_ticket uuid, p_text text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  values ('help_ticket.deleted', auth.uid(), 'help_tickets', p_ticket::text,
          jsonb_build_object('name', left(coalesce(v_name, ''), 80), 'messages', v_messages + 1, 'final', v_text));
  return jsonb_build_object('ok', true);
end;
$function$


-- help_admin_mark_read(p_ticket uuid)
CREATE OR REPLACE FUNCTION public.help_admin_mark_read(p_ticket uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  update public.help_tickets set unread_for_admin = 0 where id = p_ticket;
  return jsonb_build_object('ok', true);
end;
$function$


-- help_admin_note(p_ticket uuid, p_body text)
CREATE OR REPLACE FUNCTION public.help_admin_note(p_ticket uuid, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, body) values (p_ticket, 'note', v_body);
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.admin_note', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('length', char_length(v_body)));
  return jsonb_build_object('ok', true);
end;
$function$


-- help_admin_reply(p_ticket uuid, p_body text, p_label text, p_author text)
CREATE OR REPLACE FUNCTION public.help_admin_reply(p_ticket uuid, p_body text, p_label text DEFAULT NULL::text, p_author text DEFAULT 'admin'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  values ('help.admin_reply', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('author', v_author));
  return jsonb_build_object('ok', true);
end;
$function$


-- help_admin_set_status(p_ticket uuid, p_status text)
CREATE OR REPLACE FUNCTION public.help_admin_set_status(p_ticket uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_status, '') not in ('waiting_support', 'answered', 'closed') then raise exception 'invalid_status'; end if;
  update public.help_tickets set status = p_status, updated_at = now() where id = p_ticket;
  if not found then raise exception 'not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.ticket_status', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end;
$function$


-- review_order(p_order_id uuid, p_decision text)
CREATE OR REPLACE FUNCTION public.review_order(p_order_id uuid, p_decision text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  o public.orders%rowtype;
  used integer;
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_decision is null or p_decision not in ('accept', 'reject') then raise exception 'invalid_decision'; end if;
  select * into o from public.orders where id = p_order_id and seller_id = auth.uid() for update;
  if not found or o.review_status <> 'pending' then raise exception 'order_not_found'; end if;
  if p_decision = 'reject' and o.payment_status in ('paid', 'refunded') then
    raise exception 'paid_order_cannot_reject: a paid order cannot be rejected, refund it with the payment provider first';
  end if;

  perform set_config('orderly.review', 'on', true);
  if p_decision = 'accept' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(o.seller_id::text));
    select count(*) into used from public.orders
     where seller_id = o.seller_id and id <> o.id and review_status = 'accepted'
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if used >= public.free_plan_limit() then
      perform set_config('orderly.review', 'off', true);
      raise exception 'free_plan_limit_reached';
    end if;
    update public.orders set review_status = 'accepted', status = 'confirmed', updated_at = now() where id = o.id;
  else
    update public.orders set review_status = 'rejected', status = 'cancelled', updated_at = now() where id = o.id;
  end if;
  perform set_config('orderly.review', 'off', true);
  return o.id;
end;
$function$


-- seller_mark_refund_state(p_order uuid, p_state text, p_reason text)
CREATE OR REPLACE FUNCTION public.seller_mark_refund_state(p_order uuid, p_state text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  values ('order.refund_state', auth.uid(), 'order', p_order::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end $function$


-- set_gateway_enabled(p_gateway text, p_enabled boolean)
CREATE OR REPLACE FUNCTION public.set_gateway_enabled(p_gateway text, p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_seller uuid := auth.uid();
  v_sealed text;
begin
  if v_seller is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from public.sellers s where s.id = v_seller and s.status = 'active') then
    raise exception 'forbidden';
  end if;
  select g.sealed into v_sealed from public.seller_gateways g
   where g.seller_id = v_seller and g.gateway = p_gateway;
  if not found then
    raise exception 'gateway_not_found';
  end if;
  if p_enabled and (v_sealed is null or length(v_sealed) = 0) then
    raise exception 'gateway_not_sealed';
  end if;
  update public.seller_gateways g set enabled = p_enabled
   where g.seller_id = v_seller and g.gateway = p_gateway;
end;
$function$


-- set_store(p_slug text, p_open boolean)
CREATE OR REPLACE FUNCTION public.set_store(p_slug text, p_open boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_open is null then raise exception 'invalid_store'; end if;
  if slug = '' then
    if p_open then raise exception 'invalid_store'; end if;
    update public.sellers set store_open = false, updated_at = now() where id = auth.uid();
    return;
  end if;
  if slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' or slug ~ '--' or public.reserved_store_slug(slug) then
    raise exception 'invalid_store_slug';
  end if;
  begin
    update public.sellers set store_slug = slug, store_open = p_open, updated_at = now() where id = auth.uid();
  exception when unique_violation then
    raise exception 'store_slug_taken';
  end;
  if not found then raise exception 'seller_not_found'; end if;
end;
$function$


-- update_order_details(p_order_id uuid, p_order jsonb, p_items jsonb)
CREATE OR REPLACE FUNCTION public.update_order_details(p_order_id uuid, p_order jsonb, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  updated_id uuid;
  same boolean;
begin
  perform public.validate_order_items(p_items);

  -- row lock first: concurrent edits of one order serialise here
  perform 1 from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;

  select coalesce(
    (select jsonb_agg(jsonb_build_object('n', i.name, 'q', i.quantity, 'p', i.price) order by i.position)
       from public.order_items i where i.order_id = p_order_id), '[]'::jsonb)
    = coalesce(
    (select jsonb_agg(jsonb_build_object('n', e.value ->> 'name', 'q', (e.value ->> 'quantity')::integer, 'p', (e.value ->> 'price')::numeric) order by e.ord)
       from jsonb_array_elements(p_items) with ordinality as e(value, ord)), '[]'::jsonb)
  into same;

  if not same then
    delete from public.order_items where order_id = p_order_id;
    insert into public.order_items (order_id, name, quantity, price, position)
    select p_order_id, e.value ->> 'name', (e.value ->> 'quantity')::integer,
           (e.value ->> 'price')::numeric, (e.ord - 1)::integer
      from jsonb_array_elements(p_items) with ordinality as e(value, ord);
  end if;

  update public.orders set
    customer_name = p_order ->> 'customer_name',
    customer_phone = p_order ->> 'customer_phone',
    customer_address = nullif(p_order ->> 'customer_address', ''),
    channel = p_order ->> 'channel',
    notes = nullif(p_order ->> 'notes', ''),
    payment_method = p_order ->> 'payment_method',
    payment_status = p_order ->> 'payment_status',
    delivery_status = p_order ->> 'delivery_status',
    updated_at = now()
  where id = p_order_id
  returning id into updated_id;

  if updated_id is null then
    raise exception 'order_not_found';
  end if;
  return p_order_id;
end;
$function$


```
