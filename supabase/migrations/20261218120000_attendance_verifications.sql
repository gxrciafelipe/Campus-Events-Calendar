-- Attendance verifications: a host marks a person as attended; that one row is the verification.
-- PLAN.md sections 4 (data model) and 6 (matrix rows 7, 14, 15, 21 and 22).

-- One row per person per event, so the first host's verification is enough and a second one has
-- nothing to add. Clients name the event and the person, never the verifier or the time.
create table public.attendance_verifications (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Filled by the database with the signed-in host or admin. Null once that person's account is
  -- gone: the attendance they confirmed still counts.
  verified_by uuid default auth.uid() references public.profiles (id) on delete set null,
  verified_at timestamptz not null default now(),
  primary key (event_id, user_id),
  -- Nobody, admin included, confirms their own attendance.
  constraint attendance_verifications_not_self check (verified_by <> user_id)
);

-- The primary key covers lookups by event. These cover "my attended events" and the foreign keys,
-- so deleting an account finds its rows quickly.
create index attendance_verifications_user_id_idx on public.attendance_verifications (user_id);
create index attendance_verifications_verified_by_idx
  on public.attendance_verifications (verified_by);

alter table public.attendance_verifications enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing, then grant only what the matrix allows. No update: a verification is made
-- or undone, never edited. Visitors get nothing.

revoke all on table public.attendance_verifications from public, anon, authenticated;
grant select, delete on table public.attendance_verifications to authenticated;
grant insert (event_id, user_id) on table public.attendance_verifications to authenticated;

-- Helpers ---------------------------------------------------------------------------------------
-- The parameters are written with the function's name because the tables have columns called the
-- same, and the column would win.

-- When attendance at the event can be marked or undone: from 30 minutes before it starts until 7
-- days after it ends, both ends included. The only place those two values live. Runs with the
-- caller's rights, so it answers only for events the caller can see; null for any other.
create function public.attendance_window(event_id uuid)
returns tstzrange
language sql
stable
set search_path = ''
as $$
  select tstzrange(
    event.starts_at - interval '30 minutes',
    event.ends_at + interval '7 days',
    '[]'
  )
  from public.events as event
  where event.id = attendance_window.event_id;
$$;

-- True when the person is going to the event. Answered only for people who manage the event, who
-- can already see who is going (matrix row 7); false for everyone else, so it reveals no RSVP.
-- Security definer, because rsvps shows each person only their own rows.
create function public.is_going(event_id uuid, user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_manage_event(is_going.event_id)
    and exists (
      select 1
      from public.rsvps as rsvp
      where rsvp.event_id = is_going.event_id
        and rsvp.user_id = is_going.user_id
    );
$$;

revoke all on function public.attendance_window(uuid) from public, anon, service_role;
revoke all on function public.is_going(uuid, uuid) from public, anon, service_role;
grant execute on function public.attendance_window(uuid) to authenticated;
grant execute on function public.is_going(uuid, uuid) to authenticated;

-- Policies --------------------------------------------------------------------------------------

-- The person must be going: a host marks people from the going list. Nobody attends a cancelled
-- event. Verifying oneself is stopped by the check constraint, for everyone.
create policy "attendance_verifications: hosts and admin verify people going, during the window"
  on public.attendance_verifications
  for insert
  to authenticated
  with check (
    verified_by = (select auth.uid())
    and (public.is_event_host(event_id) or (select public.is_admin()))
    and now() <@ public.attendance_window(event_id)
    and exists (
      select 1
      from public.events
      where events.id = attendance_verifications.event_id
        and events.status <> 'cancelled'
    )
    and public.is_going(event_id, user_id)
  );

-- Any host of the event can undo it, whoever marked it. Also once the event is cancelled, so the
-- hosts can clear what was marked before.
create policy "attendance_verifications: hosts and admin undo, during the window"
  on public.attendance_verifications
  for delete
  to authenticated
  using (
    (public.is_event_host(event_id) or (select public.is_admin()))
    and now() <@ public.attendance_window(event_id)
  );

-- can_manage_event() includes the admin, who therefore reads every row.
create policy "attendance_verifications: read own rows, event managers read the event's"
  on public.attendance_verifications
  for select
  to authenticated
  using (user_id = (select auth.uid()) or public.can_manage_event(event_id));

-- Attendee list ---------------------------------------------------------------------------------

-- Same list as before, now saying who has been marked as attended. The returned columns change,
-- so the function is replaced, not altered.
drop function public.event_attendees(uuid);

create function public.event_attendees(event_id uuid)
returns table (user_id uuid, display_name text, created_at timestamptz, verified boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    rsvp.user_id,
    profile.display_name,
    rsvp.created_at,
    exists (
      select 1
      from public.attendance_verifications as verification
      where verification.event_id = rsvp.event_id
        and verification.user_id = rsvp.user_id
    )
  from public.rsvps as rsvp
  join public.profiles as profile on profile.id = rsvp.user_id
  where rsvp.event_id = event_attendees.event_id
    and (select public.can_manage_event(event_attendees.event_id))
  order by rsvp.created_at, rsvp.user_id;
$$;

revoke all on function public.event_attendees(uuid) from public, anon, service_role;
grant execute on function public.event_attendees(uuid) to authenticated;
