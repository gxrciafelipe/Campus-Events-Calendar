-- Account deletion: a person deletes their own account from the profile page (T49).
--
-- The delete-account Edge Function verifies the caller's access token, asks
-- account_deletion_blockers() whether anything stops the deletion, then deletes the auth user with
-- the service role. Every foreign key to profiles already says what happens next (PLAN.md section
-- 4), so no foreign key changes here:
--   * cascade: the profile, RSVPs (each event's going_count goes down with them), memberships, host
--     rows, attendance verifications and requests of the person, badges, push subscriptions,
--     notification settings and the reminder log;
--   * set null: events they created, verifications and request decisions they made, memberships
--     and Instagram posts they added, reports they sent.
--
-- One thing stops it: keep_last_event_host() refuses to leave an upcoming published event without
-- a host. This function lists exactly those events, so the Edge Function can say which ones before
-- trying, and the trigger stays the rule that holds whatever the caller does.

-- Upcoming published events where the account is the only host: the events whose last host the
-- trigger would refuse to remove. Soonest first. Events that have started keep their host row
-- until the account goes, and then go on without one, as keep_last_event_host() allows.
--
-- Security invoker and callable by the service role only: the account is named by the Edge
-- Function, which took it from the caller's verified token.
create function public.account_deletion_blockers(account_id uuid)
returns table (event_id uuid, title text, starts_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select event.id, event.title, event.starts_at
  from public.event_hosts as host
  join public.events as event on event.id = host.event_id
  where host.user_id = account_deletion_blockers.account_id
    and event.status = 'published'
    and event.starts_at > now()
    and not exists (
      select 1
      from public.event_hosts as other
      where other.event_id = event.id
        and other.user_id <> account_deletion_blockers.account_id
    )
  order by event.starts_at, event.id;
$$;

revoke all on function public.account_deletion_blockers(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_blockers(uuid) to service_role;
