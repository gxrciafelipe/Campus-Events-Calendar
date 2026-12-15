-- Profiles: one row per auth user, created by trigger, with a role no client can change.
-- PLAN.md sections 4 (data model) and 6 (matrix rows 18 to 21).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'New member',
  email text not null,
  role text not null default 'user',
  created_at timestamptz not null default now(),
  constraint profiles_display_name_length check (char_length(display_name) between 2 and 40),
  -- No leading or trailing spaces and no control characters (tabs, line breaks).
  constraint profiles_display_name_format check (
    display_name = btrim(display_name) and display_name !~ '[[:cntrl:]]'
  ),
  constraint profiles_role_valid check (role in ('user', 'admin'))
);

alter table public.profiles enable row level security;

-- Supabase grants everything on new public tables to the client roles. Start from nothing,
-- then grant only what the matrix allows. Insert and delete are never granted.
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

-- True when the current user is an admin; false for everyone else, including visitors.
-- Security definer, so policies on profiles can call it without recursing into themselves.
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

create policy "profiles: read own row, admin reads all"
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy "profiles: update own row"
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Sign-up metadata is controlled by the person signing up. Only the display name is read from
-- it, and a name that breaks the constraints becomes the fallback instead of blocking sign-up.
-- Google sends the name as full_name and name.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_name text := btrim(
    coalesce(
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      ''
    )
  );
begin
  if char_length(new_name) not between 2 and 40 or new_name ~ '[[:cntrl:]]' then
    new_name := 'New member';
  end if;

  insert into public.profiles (id, display_name, email, role)
  values (new.id, new_name, new.email, 'user');

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();
