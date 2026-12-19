-- Notifications storage: web push subscriptions, each person's reminder settings, and the log that
-- makes the daily digest idempotent.
-- PLAN.md sections 4 (later tables) and 8 (reminders).
--
-- Clients see and change only their own subscriptions and settings. The reminder log and the
-- function that lists who is due belong to the send-reminders Edge Function, which runs with the
-- service role; clients can neither read nor write them.

-- Push subscriptions ----------------------------------------------------------------------------

-- One row per browser a person subscribed from. The keys are the browser's PushSubscription keys,
-- which the sender needs to encrypt the message.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  -- Always the signed-in user: filled by the database, clients cannot name it.
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth_key text not null,
  -- Web push only for now; native push tokens (Phase 6) widen this in their own migration.
  platform text not null default 'web',
  created_at timestamptz not null default now(),
  -- The same browser subscribing twice for the same person is one row.
  constraint push_subscriptions_user_endpoint_key unique (user_id, endpoint),
  -- The sender posts to this address, so only a plain https URL of reasonable length.
  constraint push_subscriptions_endpoint_format check (
    endpoint ~ '^https://[^[:space:]]+$' and char_length(endpoint) <= 2048
  ),
  constraint push_subscriptions_keys_length check (
    char_length(p256dh) between 1 and 256 and char_length(auth_key) between 1 and 256
  ),
  constraint push_subscriptions_platform_valid check (platform in ('web'))
);

-- The unique constraint covers lookups by person and the foreign key.

alter table public.push_subscriptions enable row level security;

-- A client names the endpoint and its keys; the person, the platform and the time are the
-- database's. No update: a changed subscription is deleted and inserted again. Visitors get
-- nothing.
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select, delete on table public.push_subscriptions to authenticated;
grant insert (endpoint, p256dh, auth_key) on table public.push_subscriptions to authenticated;

create policy "push_subscriptions: insert own"
  on public.push_subscriptions
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

-- Only one's own, the admin included: nobody needs another person's endpoints.
create policy "push_subscriptions: read own"
  on public.push_subscriptions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "push_subscriptions: delete own"
  on public.push_subscriptions
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- Notification settings -------------------------------------------------------------------------

-- One row per person, created when they first change a setting. No row means everything is off.
create table public.notification_settings (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  push_enabled boolean not null default false,
  -- Email reminders wait for a domain (PLAN.md section 2): clients cannot turn this on yet.
  email_enabled boolean not null default false
);

alter table public.notification_settings enable row level security;

-- A client writes only push_enabled. Update is there so the toggle can be turned off and on
-- again without losing the row.
revoke all on table public.notification_settings from public, anon, authenticated;
grant select, delete on table public.notification_settings to authenticated;
grant insert (push_enabled), update (push_enabled)
  on table public.notification_settings to authenticated;

create policy "notification_settings: insert own"
  on public.notification_settings
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "notification_settings: read own"
  on public.notification_settings
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "notification_settings: update own"
  on public.notification_settings
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "notification_settings: delete own"
  on public.notification_settings
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- Reminder log ----------------------------------------------------------------------------------

-- One row per reminder sent for an event to a person on a channel: the idempotency key. Written by
-- the send-reminders Edge Function after sending, so a second run sends nothing twice.
create table public.reminder_log (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  channel text not null,
  sent_at timestamptz not null default now(),
  primary key (event_id, user_id, channel),
  constraint reminder_log_channel_valid check (channel in ('push'))
);

-- The primary key covers lookups by event. This covers the foreign key, so deleting an account
-- finds its rows quickly.
create index reminder_log_user_id_idx on public.reminder_log (user_id);

-- RLS on and no policy, and no grant to clients: only the service role, which bypasses RLS,
-- touches this table.
alter table public.reminder_log enable row level security;

revoke all on table public.reminder_log from public, anon, authenticated;

-- Who is due -------------------------------------------------------------------------------------

-- The (person, event) pairs for the digest of one campus day: events starting that day, in the
-- campus time zone, that the person marked going, that are published (not cancelled), for people
-- who turned push reminders on and have a subscription, and with no push reminder logged yet.
-- The day defaults to today on campus; the sender can name another one.
--
-- The campus time zone is the one in src/lib/config.ts (CAMPUS_TIME_ZONE).
--
-- Security invoker and callable by the service role only, which reads every row. Even if a
-- client were ever granted it, RLS would limit it to their own rows.
create function public.reminders_due(
  day date default (now() at time zone 'America/Detroit')::date
)
returns table (user_id uuid, event_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select rsvp.user_id, rsvp.event_id
  from public.rsvps as rsvp
  join public.events as event on event.id = rsvp.event_id
  join public.notification_settings as settings on settings.user_id = rsvp.user_id
  where event.status = 'published'
    and event.starts_at >= (reminders_due.day::timestamp at time zone 'America/Detroit')
    and event.starts_at < ((reminders_due.day + 1)::timestamp at time zone 'America/Detroit')
    and settings.push_enabled
    and exists (
      select 1
      from public.push_subscriptions as subscription
      where subscription.user_id = rsvp.user_id
    )
    and not exists (
      select 1
      from public.reminder_log as log
      where log.event_id = rsvp.event_id
        and log.user_id = rsvp.user_id
        and log.channel = 'push'
    )
  order by rsvp.user_id, event.starts_at, event.id;
$$;

revoke all on function public.reminders_due(date) from public, anon, authenticated;
grant execute on function public.reminders_due(date) to service_role;
