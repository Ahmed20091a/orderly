-- CSP violation reports, append-only.
-- Browsers POST violation reports to /api/csp-report; the app writes them
-- through record_csp_report, which validates and truncates inside the
-- database. Nobody updates or deletes, not even the service role.
create table if not exists public.csp_reports (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  directive text not null,
  blocked_uri text not null default '',
  document_url text not null default '',
  disposition text not null default '',
  identity_hash text not null default ''
);
alter table public.csp_reports enable row level security;
revoke all on public.csp_reports from anon, authenticated;
grant insert, select on public.csp_reports to service_role;
revoke update, delete, truncate on public.csp_reports from service_role;
grant usage, select on sequence public.csp_reports_id_seq to service_role;

create or replace function public.record_csp_report(p_directive text, p_blocked_uri text, p_document_url text, p_disposition text, p_identity_hash text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- A CSP directive name is lowercase letters, digits and dashes; anything else is not a report we keep.
  if p_directive is null or p_directive !~ '^[a-z0-9-]{1,120}$' then
    return false;
  end if;
  insert into public.csp_reports (directive, blocked_uri, document_url, disposition, identity_hash)
  values (p_directive,
          left(coalesce(p_blocked_uri, ''), 500),
          left(coalesce(p_document_url, ''), 500),
          left(coalesce(p_disposition, ''), 20),
          left(coalesce(p_identity_hash, ''), 64));
  return true;
end $$;
revoke all on function public.record_csp_report(text, text, text, text, text) from public;
grant execute on function public.record_csp_report(text, text, text, text, text) to service_role;
