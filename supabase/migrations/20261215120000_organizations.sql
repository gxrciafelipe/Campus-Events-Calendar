-- Organizations, memberships and categories. Organizations are data: no name appears here.
-- PLAN.md sections 4 (data model) and 6 (matrix rows 16, 17 and 24).

-- Tables ----------------------------------------------------------------------------------------

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  label text not null,
  color_key text not null,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  constraint organizations_name_key unique (name),
  constraint organizations_name_length check (char_length(name) between 2 and 80),
  constraint organizations_name_format check (name = btrim(name) and name !~ '[[:cntrl:]]'),
  constraint organizations_label_length check (char_length(label) between 2 and 24),
  constraint organizations_label_format check (label = btrim(label) and label !~ '[[:cntrl:]]'),
  -- The organization label colors in DESIGN.md.
  constraint organizations_color_key_valid check (
    color_key in ('teal', 'green', 'purple', 'magenta', 'orange', 'olive', 'brown', 'slate')
  )
);

create table public.memberships (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Filled by the database, never by the client. Null once that admin's account is gone.
  added_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

-- The primary key covers lookups by organization; these cover lookups and cascades by person.
create index memberships_user_id_idx on public.memberships (user_id);
create index memberships_added_by_idx on public.memberships (added_by);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  name text not null,
  sort_order integer not null default 0,
  constraint categories_slug_key unique (slug),
  constraint categories_slug_length check (char_length(slug) between 2 and 40),
  constraint categories_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint categories_name_length check (char_length(name) between 2 and 40),
  constraint categories_name_format check (name = btrim(name) and name !~ '[[:cntrl:]]')
);

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.categories enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing, then grant only what the matrix allows. The policies below narrow every
-- write to admins.

revoke all on table public.organizations from public, anon, authenticated;
revoke all on table public.memberships from public, anon, authenticated;
revoke all on table public.categories from public, anon, authenticated;

-- Deleting an organization also deletes its memberships. Archiving is the reversible choice.
grant select on table public.organizations to anon, authenticated;
grant delete on table public.organizations to authenticated;
grant insert (name, label, color_key, is_archived) on table public.organizations to authenticated;
grant update (name, label, color_key, is_archived) on table public.organizations to authenticated;

-- No update: a membership is added or removed, never edited.
grant select, delete on table public.memberships to authenticated;
grant insert (organization_id, user_id) on table public.memberships to authenticated;

grant select on table public.categories to anon, authenticated;
grant delete on table public.categories to authenticated;
grant insert (slug, name, sort_order) on table public.categories to authenticated;
grant update (slug, name, sort_order) on table public.categories to authenticated;

-- Helper ----------------------------------------------------------------------------------------

-- True when the current user belongs to the organization; false for everyone else, including
-- visitors and admins without a membership. Security definer, so the policy on memberships can
-- call it without recursing into itself.
create function public.is_org_member(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships
    where organization_id = org_id
      and user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
grant execute on function public.is_org_member(uuid) to anon, authenticated, service_role;

-- Policies --------------------------------------------------------------------------------------

create policy "organizations: everyone reads"
  on public.organizations
  for select
  to anon, authenticated
  using (true);

create policy "organizations: admin inserts"
  on public.organizations
  for insert
  to authenticated
  with check ((select public.is_admin()));

create policy "organizations: admin updates"
  on public.organizations
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "organizations: admin deletes"
  on public.organizations
  for delete
  to authenticated
  using ((select public.is_admin()));

create policy "memberships: read own and own organization, admin reads all"
  on public.memberships
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or public.is_org_member(organization_id)
  );

create policy "memberships: admin inserts"
  on public.memberships
  for insert
  to authenticated
  with check ((select public.is_admin()));

create policy "memberships: admin deletes"
  on public.memberships
  for delete
  to authenticated
  using ((select public.is_admin()));

create policy "categories: everyone reads"
  on public.categories
  for select
  to anon, authenticated
  using (true);

create policy "categories: admin inserts"
  on public.categories
  for insert
  to authenticated
  with check ((select public.is_admin()));

create policy "categories: admin updates"
  on public.categories
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "categories: admin deletes"
  on public.categories
  for delete
  to authenticated
  using ((select public.is_admin()));

-- Data every environment needs ------------------------------------------------------------------

insert into public.categories (slug, name, sort_order) values
  ('social', 'Social', 10),
  ('academic', 'Academic', 20),
  ('wellness', 'Wellness', 30),
  ('faith', 'Faith', 40),
  ('service', 'Service', 50),
  ('sports', 'Sports', 60),
  ('other', 'Other', 70);
