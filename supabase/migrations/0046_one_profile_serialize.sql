-- 0046: make the one-profile rule (0044) safe under concurrent writes.
-- Two sessions inserting the same login as seller and customer at the same moment could both pass the check.
-- A transaction-level advisory lock keyed on the login id makes the second one wait, then see the first row.
-- Also covers updates that change the id. Replaces the function body only (same name, same grants). Existing rows untouched.
-- Rollback: re-apply the function body from 0044 and recreate the triggers as insert-only.
create or replace function public.one_profile_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('one_profile:' || new.id::text, 0));
  if tg_table_name = 'sellers' and exists (select 1 from public.customers where id = new.id) then
    raise exception 'one_profile_per_login' using errcode = '23505';
  end if;
  if tg_table_name = 'customers' and exists (select 1 from public.sellers where id = new.id) then
    raise exception 'one_profile_per_login' using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function public.one_profile_guard() from public, anon, authenticated, service_role;

drop trigger if exists one_profile_sellers on public.sellers;
create trigger one_profile_sellers before insert or update of id on public.sellers for each row execute function public.one_profile_guard();
drop trigger if exists one_profile_customers on public.customers;
create trigger one_profile_customers before insert or update of id on public.customers for each row execute function public.one_profile_guard();
