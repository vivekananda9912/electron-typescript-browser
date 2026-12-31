begin;

create table public.browser_classes (
  code text primary key check (code <> '' and code = upper(btrim(code))),
  name text not null,
  whitelisted_websites text[] not null default '{}',
  active boolean not null default true
);

alter table public.browser_classes enable row level security;
revoke all on table public.browser_classes from public, anon, authenticated;

create function public.lookup_browser_class(class_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when active then
    jsonb_build_object('code', code, 'name', name, 'whitelistedWebsites', whitelisted_websites)
  else
    jsonb_build_object('active', false)
  end
  from public.browser_classes
  where code = upper(btrim(class_code));
$$;

revoke all on function public.lookup_browser_class(text) from public, anon, authenticated;
grant execute on function public.lookup_browser_class(text) to anon;

commit;
