-- Event reports: anyone signed in flags an event; only the admin reads and resolves them.
-- PLAN.md sections 4 (data model, later tables) and 6 (matrix rows 25 and 26).

-- A person can send a new report about the same event once their earlier one is resolved, so a
-- report has its own id. The reporter is always the signed-in user: the column is filled by the
-- database, and clients cannot name it.
create table public.event_reports (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  -- Null once that person's account is gone; the report itself stays for the admin.
  reporter_id uuid default auth.uid() references public.profiles (id) on delete set null,
  reason text not null,
  created_at timestamptz not null default now(),
  -- Null while open. Set by the admin; the trigger below stamps the database's time.
  resolved_at timestamptz,
  constraint event_reports_reason_length check (char_length(reason) between 10 and 500),
  constraint event_reports_reason_trimmed check (reason !~ '^[[:space:]]|[[:space:]]$'),
  constraint event_reports_resolved_after_created check (resolved_at >= created_at)
);

-- One open report per person per event. Accounts that are gone (null) do not collide.
create unique index event_reports_one_open_per_reporter
  on public.event_reports (event_id, reporter_id)
  where resolved_at is null;

-- These cover the foreign keys, so deleting an event or an account finds its reports quickly.
create index event_reports_event_id_idx on public.event_reports (event_id);
create index event_reports_reporter_id_idx on public.event_reports (reporter_id);

alter table public.event_reports enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing, then grant only what the matrix allows. Visitors get nothing. A client
-- names the event and the reason, never the reporter or the times; the admin writes only
-- resolved_at. Nobody deletes a report through the API: it goes with its event.

revoke all on table public.event_reports from public, anon, authenticated;
grant select on table public.event_reports to authenticated;
grant insert (event_id, reason) on table public.event_reports to authenticated;
grant update (resolved_at) on table public.event_reports to authenticated;

-- Policies --------------------------------------------------------------------------------------

-- The policy on events applies inside the subquery, so a person can report exactly the events
-- they can see. An event they cannot see is refused the same way as one that does not exist.
create policy "event_reports: signed-in users report events they can see, as themselves"
  on public.event_reports
  for insert
  to authenticated
  with check (
    reporter_id = (select auth.uid())
    and exists (select 1 from public.events where events.id = event_reports.event_id)
  );

-- Not even the reporter reads their report back after sending it.
create policy "event_reports: admin reads all"
  on public.event_reports
  for select
  to authenticated
  using ((select public.is_admin()));

create policy "event_reports: admin resolves"
  on public.event_reports
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Resolving -------------------------------------------------------------------------------------

-- A resolved report stays resolved, and says when the database first resolved it: the time the
-- client sends is replaced, so a wrong clock on the admin's device cannot make it earlier than the
-- report. Resolving it again, say from a second tab, keeps the first time.
create function public.stamp_event_report_resolution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.resolved_at is null then
    raise exception 'A resolved report cannot be reopened.'
      using errcode = 'check_violation';
  end if;

  new.resolved_at := coalesce(old.resolved_at, now());
  return new;
end;
$$;

-- Trigger functions are never called directly.
revoke all on function public.stamp_event_report_resolution()
from public, anon, authenticated, service_role;

create trigger event_reports_stamp_resolution
  before update of resolved_at on public.event_reports
  for each row
  when (new.resolved_at is distinct from old.resolved_at)
  execute function public.stamp_event_report_resolution();
