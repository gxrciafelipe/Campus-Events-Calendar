-- RSVPs: "I'm going", with a public count and private names.
-- PLAN.md sections 4 (data model) and 6 (matrix rows 4 to 7, 21 and 23).

-- A row means "going". There is no other answer, so there is no status.
create table public.rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- The primary key covers lookups by event; this covers lookups and cascades by person.
create index rsvps_user_id_idx on public.rsvps (user_id);

alter table public.rsvps enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing, then grant only what the matrix allows. No update: a row is added or
-- removed, never edited. Visitors get nothing; they see the count on the event.

revoke all on table public.rsvps from public, anon, authenticated;
grant select, delete on table public.rsvps to authenticated;
grant insert (event_id, user_id) on table public.rsvps to authenticated;

-- Policies --------------------------------------------------------------------------------------

create policy "rsvps: read own rows, admin reads all"
  on public.rsvps
  for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy "rsvps: insert own row on a published event that has not ended"
  on public.rsvps
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.events
      where events.id = rsvps.event_id
        and events.status = 'published'
        and events.ends_at > now()
    )
  );

create policy "rsvps: delete own row"
  on public.rsvps
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- Going count -----------------------------------------------------------------------------------

-- Adding to the stored number locks the event row, so simultaneous RSVPs take turns and none is
-- lost. When the event itself is being deleted there is no row left, and nothing happens.
create function public.sync_going_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.events set going_count = going_count + 1 where id = new.event_id;
  else
    update public.events set going_count = going_count - 1 where id = old.event_id;
  end if;

  return null;
end;
$$;

-- Trigger functions are never called directly.
revoke all on function public.sync_going_count() from public, anon, authenticated, service_role;

create trigger rsvps_sync_going_count
  after insert or delete on public.rsvps
  for each row
  execute function public.sync_going_count();

-- updated_at says when the event was edited. Someone marking "going" is not an edit.
drop trigger events_set_updated_at on public.events;
create trigger events_set_updated_at
  before update on public.events
  for each row
  when (new.going_count = old.going_count)
  execute function public.set_updated_at();

-- Attendee list ---------------------------------------------------------------------------------

-- Names of the people going, oldest RSVP first, for whoever can manage the event. Everyone else
-- gets no rows. Security definer, because neither rsvps nor profiles is readable to members.
create function public.event_attendees(event_id uuid)
returns table (user_id uuid, display_name text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select rsvp.user_id, profile.display_name, rsvp.created_at
  from public.rsvps as rsvp
  join public.profiles as profile on profile.id = rsvp.user_id
  where rsvp.event_id = event_attendees.event_id
    and (select public.can_manage_event(event_attendees.event_id))
  order by rsvp.created_at, rsvp.user_id;
$$;

revoke all on function public.event_attendees(uuid) from public, anon, service_role;
grant execute on function public.event_attendees(uuid) to authenticated;
