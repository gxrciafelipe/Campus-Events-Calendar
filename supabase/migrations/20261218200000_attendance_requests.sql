-- Attendance requests: a person asks the hosts to confirm they were at an event; when any one host
-- or the admin accepts, their attendance is verified. This is how walk-ins who never marked going
-- get verified.
-- PLAN.md sections 4 (data model) and 6 (matrix rows 14, 15, 27 and 28).

-- One request per person per event, decided once. A declined request stays, so the person cannot
-- ask again for that event; a pending one can be withdrawn (deleted) and sent again.
create table public.attendance_requests (
  event_id uuid not null references public.events (id) on delete cascade,
  -- Always the signed-in user: filled by the database, clients cannot name it.
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  -- The host or admin who decided. Null while pending, and once that account is gone.
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  primary key (event_id, user_id),
  constraint attendance_requests_status_valid
    check (status in ('pending', 'accepted', 'declined')),
  -- A decided request says when; a pending one has no decision at all.
  constraint attendance_requests_decision_complete check (
    (status = 'pending' and decided_at is null and decided_by is null)
    or (status <> 'pending' and decided_at is not null)
  ),
  -- Nobody, admin included, decides their own request.
  constraint attendance_requests_not_self check (decided_by <> user_id)
);

-- The primary key covers lookups by event. These cover "my requests" and the foreign keys, so
-- deleting an account finds its rows quickly.
create index attendance_requests_user_id_idx on public.attendance_requests (user_id);
create index attendance_requests_decided_by_idx on public.attendance_requests (decided_by);

alter table public.attendance_requests enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing, then grant only what the matrix allows. A client names only the event; the
-- person, the status and the decision are the database's. No update: deciding goes through the
-- functions below, which also write the verification. Delete is withdrawing. Visitors get nothing.

revoke all on table public.attendance_requests from public, anon, authenticated;
grant select, delete on table public.attendance_requests to authenticated;
grant insert (event_id) on table public.attendance_requests to authenticated;

-- Policies --------------------------------------------------------------------------------------

-- Only during the verification window, only for published events, and never for an event the
-- person hosts. No RSVP is needed: that is the point. attendance_window() and the subquery run
-- with the caller's rights, so an event the caller cannot see is refused like a missing one.
create policy "attendance_requests: request for oneself at a published event, during the window"
  on public.attendance_requests
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and not public.is_event_host(event_id)
    and now() <@ public.attendance_window(event_id)
    and exists (
      select 1
      from public.events
      where events.id = attendance_requests.event_id
        and events.status = 'published'
    )
  );

-- Members of the organization who do not host the event do not see its requests (matrix row 28).
create policy "attendance_requests: read own, hosts and admin read the event's"
  on public.attendance_requests
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_event_host(event_id)
    or (select public.is_admin())
  );

-- Withdrawing. A decided request stays: a declined one is what stops a second request.
create policy "attendance_requests: withdraw own pending request"
  on public.attendance_requests
  for delete
  to authenticated
  using (user_id = (select auth.uid()) and status = 'pending');

-- Deciding --------------------------------------------------------------------------------------
-- The parameters are written with the function's name because the tables have columns called the
-- same, and the column would win.

-- Accepts or declines one pending request, for a host of the event or the admin, during the
-- window. Accepting also verifies the attendance, in the same transaction; the badges follow from
-- the trigger on attendance_verifications. A request already decided is left as it is, so a
-- second host acting on it changes nothing. Returns the request's status afterwards.
--
-- Security definer: clients cannot update requests, and the person accepted may not be going, so
-- the insert policy on attendance_verifications is checked here instead (who, when, which event).
-- Not callable by clients; accept_attendance_request() and decline_attendance_request() are.
create function public.decide_attendance_request(event_id uuid, user_id uuid, decision text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  event public.events;
  request public.attendance_requests;
begin
  if decision not in ('accepted', 'declined') then
    raise exception 'A request is either accepted or declined, not "%".', decision
      using errcode = 'invalid_parameter_value';
  end if;

  if caller is null or caller = decide_attendance_request.user_id then
    raise exception 'Nobody decides their own attendance request.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into event from public.events where id = decide_attendance_request.event_id;

  -- Someone who may not decide learns nothing, not even whether the event or request exists.
  if not found
    or not (public.is_event_host(event.id) or public.is_admin()) then
    raise exception 'Only a host of the event or the admin can decide its attendance requests.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Simultaneous decisions on the same request take turns; the second sees it decided.
  select * into request
  from public.attendance_requests as pending
  where pending.event_id = decide_attendance_request.event_id
    and pending.user_id = decide_attendance_request.user_id
  for update;

  if not found then
    raise exception 'This person has no attendance request for this event.'
      using errcode = 'no_data_found';
  end if;

  if request.status <> 'pending' then
    return request.status;
  end if;

  if not now() <@ public.attendance_window(event.id) then
    raise exception 'Attendance requests are decided from 30 minutes before the event until 7 days after it ends.'
      using errcode = 'check_violation';
  end if;

  if decision = 'accepted' and event.status = 'cancelled' then
    raise exception 'Nobody is marked as attended at a cancelled event.'
      using errcode = 'check_violation';
  end if;

  update public.attendance_requests as pending
  set status = decision, decided_by = caller, decided_at = now()
  where pending.event_id = request.event_id
    and pending.user_id = request.user_id;

  -- Someone a host already marked from the going list stays as they were marked.
  if decision = 'accepted' then
    insert into public.attendance_verifications (event_id, user_id, verified_by)
    values (request.event_id, request.user_id, caller)
    on conflict do nothing;
  end if;

  return decision;
end;
$$;

revoke all on function public.decide_attendance_request(uuid, uuid, text)
  from public, anon, authenticated, service_role;

create function public.accept_attendance_request(event_id uuid, user_id uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select public.decide_attendance_request(
    accept_attendance_request.event_id, accept_attendance_request.user_id, 'accepted'
  );
$$;

create function public.decline_attendance_request(event_id uuid, user_id uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select public.decide_attendance_request(
    decline_attendance_request.event_id, decline_attendance_request.user_id, 'declined'
  );
$$;

revoke all on function public.accept_attendance_request(uuid, uuid)
  from public, anon, service_role;
revoke all on function public.decline_attendance_request(uuid, uuid)
  from public, anon, service_role;
grant execute on function public.accept_attendance_request(uuid, uuid) to authenticated;
grant execute on function public.decline_attendance_request(uuid, uuid) to authenticated;

-- Request list ----------------------------------------------------------------------------------

-- The event's requests with the requester's name, oldest first, for its hosts and the admin.
-- Everyone else gets no rows. Security definer, because profiles is not readable to hosts.
create function public.event_attendance_requests(event_id uuid)
returns table (user_id uuid, display_name text, status text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select request.user_id, profile.display_name, request.status, request.created_at
  from public.attendance_requests as request
  join public.profiles as profile on profile.id = request.user_id
  where request.event_id = event_attendance_requests.event_id
    and (
      (select public.is_event_host(event_attendance_requests.event_id))
      or (select public.is_admin())
    )
  order by request.created_at, request.user_id;
$$;

revoke all on function public.event_attendance_requests(uuid) from public, anon, service_role;
grant execute on function public.event_attendance_requests(uuid) to authenticated;

-- Verifications: going, or an accepted request ---------------------------------------------------

-- A host marking someone directly still needs them going (the going list). Someone whose request
-- was accepted counts too, so a host can mark them again after an undo. The subquery on
-- attendance_requests runs with the caller's rights: hosts and the admin see the event's requests.
drop policy "attendance_verifications: hosts and admin verify people going, during the window"
  on public.attendance_verifications;

create policy "attendance_verifications: hosts and admin verify people going or accepted"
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
    and (
      public.is_going(event_id, user_id)
      or exists (
        select 1
        from public.attendance_requests as request
        where request.event_id = attendance_verifications.event_id
          and request.user_id = attendance_verifications.user_id
          and request.status = 'accepted'
      )
    )
  );
