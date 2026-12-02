-- Live proof that a failed audit write aborts the order change. Runs inside one transaction that is rolled back. Expected output: edit_went_through = f, rows left after the DELETE statement = 1, leftovers 0 and 0.
\set ON_ERROR_STOP off
\echo === all inside one transaction that is ROLLED BACK at the end. Nothing persists.
begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select id as sid from public.sellers order by created_at limit 1 \gset
insert into public.orders (seller_id, customer_name, customer_phone, customer_address, total, source, review_status) values (:'sid','audit-fail-test','01000000555','x',100,'storefront','pending') returning id as oid \gset
-- force every audit_log insert to fail
create or replace function public.zz_fail_audit() returns trigger language plpgsql as $$ begin raise exception 'forced_audit_failure'; end $$;
create trigger zz_fail_audit before insert on public.audit_log for each row execute function public.zz_fail_audit();
-- act as the merchant who owns the order
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'sid', 'role','authenticated')::text, true);
\echo --- TEST 1: edit customer_name while audit insert is broken
select 'before' as when_, customer_name from public.orders where id=:'oid';
savepoint t1;
update public.orders set customer_name='audit-fail-EDITED' where id=:'oid';
rollback to savepoint t1; -- the failed statement already undid itself; this only clears the error state
\echo edit result row (name, edit_went_through):
select 'after_update_statement' as when_, customer_name, (customer_name='audit-fail-EDITED') as edit_went_through from public.orders where id=:'oid';
rollback to savepoint t1;
\echo --- TEST 2: delete while audit insert is broken
savepoint t2;
delete from public.orders where id=:'oid';
rollback to savepoint t2;
\echo rows left for the order after the DELETE statement (1 = delete was blocked, 0 = delete went through):
select count(*) as order_still_exists_after_delete_stmt from public.orders where id=:'oid';
rollback to savepoint t2;
rollback;
\echo --- after rollback: leftovers (must be 0 and 0)
\echo leftover test orders / leftover test trigger:
select count(*) as test_orders from public.orders where customer_name='audit-fail-test';
select count(*) as zz_trigger from pg_trigger where tgname='zz_fail_audit';
