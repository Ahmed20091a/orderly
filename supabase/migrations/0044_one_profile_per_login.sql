-- 0044: one login = one profile type. A login may be a merchant (sellers) OR a buyer (customers), never both.
-- Additive: two trigger functions and two triggers. Existing rows are not touched (live data already satisfies the rule: verified before applying).
-- Admin + merchant overlap is a separate owner decision and is NOT changed here.
-- Rollback: drop trigger one_profile_sellers on public.sellers; drop trigger one_profile_customers on public.customers; drop function public.one_profile_guard().

create or replace function public.one_profile_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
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
create trigger one_profile_sellers before insert on public.sellers for each row execute function public.one_profile_guard();
drop trigger if exists one_profile_customers on public.customers;
create trigger one_profile_customers before insert on public.customers for each row execute function public.one_profile_guard();
