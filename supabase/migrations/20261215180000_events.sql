-- Events and their hosts, writable only by the event's own organization and the admin.
-- PLAN.md sections 4 (data model) and 6 (matrix rows 1, 2, 8 to 11, 13 and 23).

-- Tables ----------------------------------------------------------------------------------------

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null,
  description text not null default '',
  category_id uuid not null references public.categories (id),
  location text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  flyer_path text,
  flyer_width integer,
  flyer_height integer,
  status text not null default 'draft',
  going_count integer not null default 0,
  -- Filled by the database, never by the client. Null once that person's account is gone.
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_title_length check (char_length(title) between 3 and 100),
  constraint events_title_format check (title = btrim(title) and title !~ '[[:cntrl:]]'),
  constraint events_description_length check (char_length(description) <= 4000),
  constraint events_location_length check (char_length(location) between 1 and 120),
  constraint events_location_format check (
    location = btrim(location) and location !~ '[[:cntrl:]]'
  ),
  constraint events_ends_after_start check (ends_at > starts_at),
  constraint events_flyer_size_positive check (flyer_width > 0 and flyer_height > 0),
  constraint events_status_valid check (status in ('draft', 'published', 'cancelled')),
  constraint events_going_count_not_negative check (going_count >= 0)
);

create index events_starts_at_idx on public.events (starts_at);
create index events_organization_id_starts_at_idx on public.events (organization_id, starts_at);
-- These cover the foreign keys, and "events I created".
create index events_category_id_idx on public.events (category_id);
create index events_created_by_idx on public.events (created_by);

create table public.event_hosts (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Always overwritten by a trigger with the name in profiles.
  display_name text not null default '',
  primary key (event_id, user_id)
);

create index event_hosts_user_id_idx on public.event_hosts (user_id);

alter table public.events enable row level security;
alter table public.event_hosts enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing, then grant only what the matrix allows.

revoke all on table public.events from public, anon, authenticated;
revoke all on table public.event_hosts from public, anon, authenticated;

grant select on table public.events to anon, authenticated;
grant delete on table public.events to authenticated;
grant insert (
  organization_id, title, description, category_id, location, starts_at, ends_at,
  flyer_path, flyer_width, flyer_height, status
) on table public.events to authenticated;
-- organization_id is here for the admin only: check_event_organization() stops everyone else.
grant update (
  organization_id, title, description, category_id, location, starts_at, ends_at,
  flyer_path, flyer_width, flyer_height, status
) on table public.events to authenticated;

-- No update: a host is added or removed, never edited.
grant select on table public.event_hosts to anon, authenticated;
grant delete on table public.event_hosts to authenticated;
grant insert (event_id, user_id) on table public.event_hosts to authenticated;

-- Helpers ---------------------------------------------------------------------------------------
-- The parameter is written with the function's name because event_hosts has a column called the
-- same, and the column would win.

-- True when the current user is a host of the event; false for everyone else, admins included.
create function public.is_event_host(event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.event_hosts as host
    where host.event_id = is_event_host.event_id
      and host.user_id = (select auth.uid())
  );
$$;

-- True when the event exists and the current user is an admin or belongs to its organization.
create function public.can_manage_event(event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events as event
    where event.id = can_manage_event.event_id
      and (public.is_admin() or public.is_org_member(event.organization_id))
  );
$$;

revoke all on function public.is_event_host(uuid) from public;
revoke all on function public.can_manage_event(uuid) from public;
grant execute on function public.is_event_host(uuid) to anon, authenticated, service_role;
grant execute on function public.can_manage_event(uuid) to anon, authenticated, service_role;

-- Policies --------------------------------------------------------------------------------------

create policy "events: everyone reads published and cancelled, organization and admin read drafts"
  on public.events
  for select
  to anon, authenticated
  using (
    status in ('published', 'cancelled')
    or (select public.is_admin())
    or public.is_org_member(organization_id)
  );

create policy "events: organization and admin insert as themselves"
  on public.events
  for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and ((select public.is_admin()) or public.is_org_member(organization_id))
  );

-- The check looks at the organization in the new row; can_manage_event() would read the old one.
create policy "events: organization and admin update"
  on public.events
  for update
  to authenticated
  using (public.can_manage_event(id))
  with check ((select public.is_admin()) or public.is_org_member(organization_id));

create policy "events: admin deletes"
  on public.events
  for delete
  to authenticated
  using ((select public.is_admin()));

-- The policy on events applies inside this subquery, so hosts are visible exactly where the
-- event is.
create policy "event_hosts: read wherever the event is readable"
  on public.event_hosts
  for select
  to anon, authenticated
  using (exists (select 1 from public.events where events.id = event_hosts.event_id));

create policy "event_hosts: event managers insert"
  on public.event_hosts
  for insert
  to authenticated
  with check (public.can_manage_event(event_id));

create policy "event_hosts: event managers delete"
  on public.event_hosts
  for delete
  to authenticated
  using (public.can_manage_event(event_id));

-- Event triggers --------------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger events_set_updated_at
  before update on public.events
  for each row
  execute function public.set_updated_at();

-- An archived organization gets no new events, created or moved in. Only an admin moves an event,
-- and only when its hosts already belong to the organization it moves to.
create function public.check_event_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.organization_id = old.organization_id then
      return new;
    end if;

    -- auth.uid() is null only outside the API, for example in the SQL editor.
    if (select auth.uid()) is not null and not public.is_admin() then
      raise exception 'Only an admin can move an event to another organization.'
        using errcode = 'insufficient_privilege';
    end if;

    if exists (
      select 1
      from public.event_hosts as host
      where host.event_id = new.id
        and not exists (
          select 1
          from public.memberships as membership
          where membership.organization_id = new.organization_id
            and membership.user_id = host.user_id
        )
    ) then
      raise exception 'Every host must be a member of the organization the event moves to.'
        using errcode = 'check_violation';
    end if;
  end if;

  if exists (
    select 1 from public.organizations where id = new.organization_id and is_archived
  ) then
    raise exception 'An archived organization cannot get new events.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger events_check_organization
  before insert or update of organization_id on public.events
  for each row
  execute function public.check_event_organization();

-- A new event has no hosts yet, so it starts as a draft and is published once it has one.
create function public.check_event_has_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'published' then
    return new;
  end if;

  if not exists (select 1 from public.event_hosts where event_id = new.id) then
    raise exception 'An event needs at least one host before it can be published.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger events_check_has_host
  before insert or update of status on public.events
  for each row
  when (new.status = 'published')
  execute function public.check_event_has_host();

-- Host triggers ---------------------------------------------------------------------------------

-- The lock makes a rename happening at the same moment wait, and then update this row too.
create function public.set_event_host_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select profile.display_name
  into new.display_name
  from public.profiles as profile
  where profile.id = new.user_id
  for share;

  -- Nobody with that id: the foreign key rejects the row.
  new.display_name := coalesce(new.display_name, '');
  return new;
end;
$$;

create trigger event_hosts_set_name
  before insert on public.event_hosts
  for each row
  execute function public.set_event_host_name();

-- Runs after the insert, so the policy has already turned away anyone who cannot manage the
-- event. Before it, the two different errors would tell an outsider who belongs to the
-- organization. The locks make a simultaneous move or membership removal wait.
create function public.check_event_host_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_organization_id uuid;
begin
  select event.organization_id
  into event_organization_id
  from public.events as event
  where event.id = new.event_id
  for share;

  perform 1
  from public.memberships as membership
  where membership.organization_id = event_organization_id
    and membership.user_id = new.user_id
  for key share;

  if not found then
    raise exception 'A host must be a member of the organization that runs the event.'
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

create trigger event_hosts_check_membership
  after insert on public.event_hosts
  for each row
  execute function public.check_event_host_membership();

-- A published event keeps at least one host. The rule gives way when the event or its
-- organization is being deleted, and for a deleted account once the event has started.
create function public.keep_last_event_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event public.events;
begin
  -- The lock makes two hosts leaving at the same moment take turns, so the second one is seen
  -- as the last. It also makes a simultaneous publish wait, so drafts are locked too.
  select *
  into event
  from public.events
  where id = old.event_id
  for no key update;

  if not found or event.status <> 'published' then
    return null;
  end if;

  if not exists (select 1 from public.organizations where id = event.organization_id) then
    return null;
  end if;

  if exists (select 1 from public.event_hosts where event_id = old.event_id) then
    return null;
  end if;

  if event.starts_at <= now()
    and not exists (select 1 from public.profiles where id = old.user_id)
  then
    return null;
  end if;

  raise exception 'The last host of a published event cannot be removed.'
    using errcode = 'check_violation', detail = format('Event: %s', event.title);
end;
$$;

create trigger event_hosts_keep_last
  after delete on public.event_hosts
  for each row
  execute function public.keep_last_event_host();

-- Triggers on other tables ----------------------------------------------------------------------

create function public.sync_event_host_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.event_hosts
  set display_name = new.display_name
  where user_id = new.id;

  return null;
end;
$$;

create trigger profiles_sync_event_host_name
  after update of display_name on public.profiles
  for each row
  when (new.display_name is distinct from old.display_name)
  execute function public.sync_event_host_name();

-- Events that have started keep their hosts: they are the record of who ran them.
create function public.remove_former_member_as_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.event_hosts as host
  using public.events as event
  where host.event_id = event.id
    and host.user_id = old.user_id
    and event.organization_id = old.organization_id
    and event.starts_at > now();

  return null;
end;
$$;

create trigger memberships_remove_host
  after delete on public.memberships
  for each row
  execute function public.remove_former_member_as_host();

-- Trigger functions are never called directly.
revoke all on function
  public.set_updated_at(),
  public.check_event_organization(),
  public.check_event_has_host(),
  public.set_event_host_name(),
  public.check_event_host_membership(),
  public.keep_last_event_host(),
  public.sync_event_host_name(),
  public.remove_former_member_as_host()
from public, anon, authenticated, service_role;
