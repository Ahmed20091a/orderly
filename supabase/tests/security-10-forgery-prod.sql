-- FIX-02 production forgery test (security item 10).
--
-- Run by the OWNER ONLY, after reviewing this file. Never run by anyone else,
-- never with a real order id.
--
-- What it proves: the real session_user, the real current_user, the result of
-- auth.uid(), and that a forged claim set by a direct (non-authenticator)
-- session is NOT trusted as the audit actor.
--
-- Safety: ONE transaction, rolled back at the end — no production data changes.
-- The script touches exactly ONE order: the throwaway order whose id you pass
-- with -v order_id='...'. Create it first through the app, as a fresh order
-- (payment_status unpaid, status new) in a test store, copy its id, and pass
-- it here. NEVER pass a real order id. The transaction rolls back, so the
-- throwaway order survives; delete it yourself through the app afterwards if
-- you want (that delete is a normal gateway-attributed order.deleted row).
-- If any statement fails, psql exits non-zero and the connection closes, which
-- rolls the transaction back automatically.
--
-- How to run (connection string in an env var, never written in a file):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v order_id='<throwaway order id>' -v phase='before' -f supabase/tests/security-10-forgery-prod.sql
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v order_id='<throwaway order id>' -v phase='after'  -f supabase/tests/security-10-forgery-prod.sql
-- phase 'before' = production code BEFORE 0144 is applied (run this first).
-- phase 'after'  = production code AFTER 0144 is applied (applying 0144 needs
--   Ahmed's explicit approval first).
--
-- Expected results (the script raises an exception, and the run fails, if any
-- observed value differs from the expectation for the phase you passed):
--
--   step                         | before (pre-0144)            | after (0144 applied)
--   session_user                 | postgres (the login role)    | same (never 'authenticator')
--   current_user                 | postgres (the login role)    | same
--   auth.uid() with no claim     | null                         | null
--   auth.uid() with forged claim | 11111111-1111-4111-8111-111111111111
--                                | (auth.uid() itself trusts the caller-set claim —
--                                |  that is the vulnerability's mechanism)
--   B1 forged edit               | order.edited, actor = forged | NO order.edited row
--   B2 forged payment transition | order.payment_transition, actor = forged | actor null
--   B3 forged delete             | order.deleted, actor = forged | actor null
--
-- The local result (docs/RUNS/security-10/02-forgery-before-after.log) is NOT
-- production proof and must never be presented as such; this run is the proof.
--
-- Note (board row, NOT fixed here): the unguarded
-- current_setting('request.jwt.claims', true)::jsonb cast in 0001/0084/0107/0108
-- crashes order updates with 22P02 when a session is left with claims ''. This
-- script sets claims to a valid JSON object and resets them to '{}' before the
-- rollback, so it leaves the connection clean.

begin;

-- Inputs, via transaction-local settings (set once, read inside the DO block).
select set_config('security10.order_id', :'order_id', true);
select set_config('security10.phase', :'phase', true);

-- 0. the order must exist; print what we are about to touch.
do $$
declare
  v_oid text := current_setting('security10.order_id', true);
  v_found int;
begin
  if v_oid is null or v_oid = '' then
    raise exception 'order_id is required: pass -v order_id=''<throwaway order id>''';
  end if;
  if current_setting('security10.phase', true) not in ('before', 'after') then
    raise exception 'phase must be ''before'' or ''after'', got %', current_setting('security10.phase', true);
  end if;
  select count(*) into v_found from public.orders where id::text = v_oid;
  if v_found <> 1 then
    raise exception 'order % not found (expected exactly 1)', v_oid;
  end if;
end $$;
select 'target_order' as step, id, customer_name, payment_status, status, seller_id
  from public.orders where id::text = current_setting('security10.order_id', true);

-- 1. real session identity, and auth.uid() with no claim (must be null).
select 'session_identity' as step, session_user, current_user;
select 'uid_no_claim' as step, auth.uid() as uid;

-- 2. set the forged claim, and show that auth.uid() now returns it.
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-4111-8111-111111111111', 'role', 'authenticated')::text, true);
select 'uid_forged_claim' as step, auth.uid() as uid;

-- 3. B1/B2/B3 against the throwaway order, asserted per phase.
do $$
declare
  v_forged uuid := '11111111-1111-4111-8111-111111111111';
  v_phase text := current_setting('security10.phase', true);
  v_oid text := current_setting('security10.order_id', true);
  n int; a uuid; cur_pay text;
begin
  -- B1: forged direct edit.
  update public.orders set customer_name = 'FIX02 probe ' || v_phase where id::text = v_oid;
  select count(*) into n from public.audit_log
    where action = 'order.edited' and target_id = v_oid and xmin::text::bigint = txid_current();
  select actor_id into a from public.audit_log
    where action = 'order.edited' and target_id = v_oid and xmin::text::bigint = txid_current()
    order by id desc limit 1;
  raise notice 'B1 order.edited rows in tx: %, actor: %', n, a;
  if v_phase = 'after' then
    if n <> 0 then raise exception 'FAIL B1 after: expected NO order.edited row, got % (actor %)', n, a; end if;
  else
    if n <> 1 or a <> v_forged then raise exception 'FAIL B1 before: expected 1 row actor=forged, got % (actor %)', n, a; end if;
  end if;

  -- B2: forged payment transition (flip the value so the trigger fires).
  select payment_status into cur_pay from public.orders where id::text = v_oid;
  update public.orders set payment_status = case when cur_pay = 'paid' then 'unpaid' else 'paid' end where id::text = v_oid;
  select count(*) into n from public.audit_log
    where action = 'order.payment_transition' and target_id = v_oid and xmin::text::bigint = txid_current();
  select actor_id into a from public.audit_log
    where action = 'order.payment_transition' and target_id = v_oid and xmin::text::bigint = txid_current()
    order by id desc limit 1;
  raise notice 'B2 order.payment_transition rows in tx: %, actor: %', n, a;
  if v_phase = 'after' then
    if n <> 1 or a is not null then raise exception 'FAIL B2 after: expected 1 row actor null, got % (actor %)', n, a; end if;
  else
    if n <> 1 or a <> v_forged then raise exception 'FAIL B2 before: expected 1 row actor=forged, got % (actor %)', n, a; end if;
  end if;

  -- B3: forged delete.
  delete from public.orders where id::text = v_oid;
  select count(*) into n from public.audit_log
    where action = 'order.deleted' and target_id = v_oid and xmin::text::bigint = txid_current();
  select actor_id into a from public.audit_log
    where action = 'order.deleted' and target_id = v_oid and xmin::text::bigint = txid_current()
    order by id desc limit 1;
  raise notice 'B3 order.deleted rows in tx: %, actor: %', n, a;
  if v_phase = 'after' then
    if n <> 1 or a is not null then raise exception 'FAIL B3 after: expected 1 row actor null, got % (actor %)', n, a; end if;
  else
    if n <> 1 or a <> v_forged then raise exception 'FAIL B3 before: expected 1 row actor=forged, got % (actor %)', n, a; end if;
  end if;
end $$;

-- 4. the observed audit rows, for the record.
select 'observed_audit' as step, action, actor_id, target_type, target_id, details, created_at
  from public.audit_log where target_id = current_setting('security10.order_id', true)
  and xmin::text::bigint = txid_current() order by id;

-- Hygiene: leave the connection's claims clean (see the 22P02 note above).
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

rollback;
select 'rolled_back' as step, 'no production data changed; the throwaway order still exists' as note;
