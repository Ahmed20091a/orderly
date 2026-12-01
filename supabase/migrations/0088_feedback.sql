-- 0088: visitor/customer feedback ("صندوق الآراء"), separate from support tickets.
-- Public write goes through submit_feedback (service role only, like submit_store_order).
-- Admin reads and state changes go through definer functions with assert_admin_aal2().

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  body text not null check (char_length(body) between 1 and 2000),
  rating smallint check (rating between 1 and 5),
  kind text not null default 'visitor' check (kind in ('visitor','customer')),
  name text not null default '',
  store_slug text not null default '',
  read_at timestamptz,
  archived_at timestamptz
);
alter table public.feedback enable row level security;
revoke all on public.feedback from public, anon, authenticated;

create or replace function public.submit_feedback(p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  insert into public.feedback (body, rating, kind, name, store_slug)
  values (p_body, p_rating, coalesce(p_kind, 'visitor'), coalesce(p_name, ''), coalesce(p_store_slug, ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_feedback(text, smallint, text, text, text) from public;
grant execute on function public.submit_feedback(text, smallint, text, text, text) to service_role;

create or replace function public.admin_list_feedback()
returns table(id uuid, created_at timestamptz, body text, rating smallint, kind text, name text, store_slug text, read_at timestamptz, archived_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  return query select f.id, f.created_at, f.body, f.rating, f.kind, f.name, f.store_slug, f.read_at, f.archived_at
    from public.feedback f order by f.created_at desc limit 500;
end $$;
revoke all on function public.admin_list_feedback() from public;
grant execute on function public.admin_list_feedback() to authenticated;

create or replace function public.admin_set_feedback_state(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  if p_action = 'read' then update public.feedback set read_at = now() where id = p_id and read_at is null;
  elsif p_action = 'unread' then update public.feedback set read_at = null where id = p_id;
  elsif p_action = 'archive' then update public.feedback set archived_at = now() where id = p_id and archived_at is null;
  elsif p_action = 'unarchive' then update public.feedback set archived_at = null where id = p_id;
  else raise exception 'bad action';
  end if;
end $$;
revoke all on function public.admin_set_feedback_state(uuid, text) from public;
grant execute on function public.admin_set_feedback_state(uuid, text) to authenticated;
