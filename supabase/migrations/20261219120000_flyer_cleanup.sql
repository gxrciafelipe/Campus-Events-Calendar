-- Flyer cleanup: once an event is long over, its flyer files are removed so file storage stays
-- inside the free plan (PLAN.md section 2). The event itself is never deleted for space: it keeps
-- its RSVPs, verified attendance and badges, and only loses its picture.
--
-- The remove-old-flyers Edge Function does the work once a day with the service role. It asks
-- flyer_cleanup_candidates() what is due, takes each event's flyer off with clear_event_flyer(),
-- then removes the files through the Storage API. Files are never removed by deleting rows from
-- storage.objects in SQL: that forgets the file and leaves it in place.
--
-- Flyer paths are <organization_id>/<event_id>/<random>.webp (20261215220000_flyers_bucket.sql).

-- Retention -------------------------------------------------------------------------------------

-- How long after an event ends its flyer is kept. The only place this number lives: to change it,
-- replace this function in a new migration (docs/DEPLOY.md, "Remove old flyers").
create function public.flyer_retention()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '30 days';
$$;

revoke all on function public.flyer_retention() from public, anon, authenticated;
grant execute on function public.flyer_retention() to service_role;

-- What is due ------------------------------------------------------------------------------------

-- At most max_events pieces of work, oldest first. Each row is one of:
--   * an event that ended more than flyer_retention() ago and still has a flyer_path or a file in
--     its folder (files of replaced flyers included): event_id and flyer_path as stored now;
--   * a folder whose event no longer exists and that got no file in the last day: event_id and
--     flyer_path null.
-- paths lists every file to remove. A folder belongs to an event by the event id in it, so an
-- event moved to another organization takes its old folder along. Files whose path is not in the
-- form the app writes are left alone.
--
-- Security invoker and callable by the service role only, which reads every event and file.
create function public.flyer_cleanup_candidates(max_events integer default 100)
returns table (event_id uuid, flyer_path text, paths text[])
language sql
stable
security invoker
set search_path = ''
as $$
  with files as (
    select
      object.name,
      substring(
        object.name
        from '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
          '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/'
      )::uuid as folder_event_id,
      greatest(object.created_at, object.updated_at) as changed_at
    from storage.objects as object
    where object.bucket_id = 'flyers'
  ),
  folders as (
    select
      file.folder_event_id,
      array_agg(file.name order by file.name collate "C") as paths,
      max(file.changed_at) as changed_at
    from files as file
    where file.folder_event_id is not null
    group by file.folder_event_id
  ),
  due as (
    select
      event.id as event_id,
      event.flyer_path,
      coalesce(folder.paths, '{}'::text[]) as paths,
      event.ends_at as since
    from public.events as event
    left join folders as folder on folder.folder_event_id = event.id
    where event.ends_at < now() - public.flyer_retention()
      and (event.flyer_path is not null or folder.paths is not null)
    union all
    select null::uuid, null::text, folder.paths, folder.changed_at
    from folders as folder
    where folder.changed_at < now() - interval '1 day'
      and not exists (
        select 1 from public.events as event where event.id = folder.folder_event_id
      )
  )
  select due.event_id, due.flyer_path, due.paths
  from due
  order by due.since, due.paths[1] collate "C"
  limit greatest(coalesce(flyer_cleanup_candidates.max_events, 0), 0);
$$;

revoke all on function public.flyer_cleanup_candidates(integer) from public, anon, authenticated;
grant execute on function public.flyer_cleanup_candidates(integer) to service_role;

-- Clearing --------------------------------------------------------------------------------------

-- Takes the flyer off an event that is past retention, but only while flyer_path still holds the
-- path the cleanup read: a flyer replaced in the meantime is left alone. True when it cleared it.
-- The cleanup removes the files only after this, so the event never points at a missing file.
--
-- Security invoker and callable by the service role only.
create function public.clear_event_flyer(event_id uuid, expected_flyer_path text)
returns boolean
language sql
volatile
security invoker
set search_path = ''
as $$
  with cleared as (
    update public.events as event
    set flyer_path = null, flyer_width = null, flyer_height = null
    where event.id = clear_event_flyer.event_id
      and event.flyer_path = clear_event_flyer.expected_flyer_path
      and event.ends_at < now() - public.flyer_retention()
    returning event.id
  )
  select exists (select 1 from cleared);
$$;

revoke all on function public.clear_event_flyer(uuid, text) from public, anon, authenticated;
grant execute on function public.clear_event_flyer(uuid, text) to service_role;

-- Schedule --------------------------------------------------------------------------------------

-- True in the 03:00 campus hour, when the daily cleanup runs. pg_cron counts in UTC, so the job
-- fires at 07:00 and 08:00 UTC and this lets exactly one of them through, in summer and winter.
-- The campus time zone is the one in src/lib/config.ts (CAMPUS_TIME_ZONE).
create function public.is_flyer_cleanup_hour(instant timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select extract(hour from is_flyer_cleanup_hour.instant at time zone 'America/Detroit') = 3;
$$;

revoke all on function public.is_flyer_cleanup_hour(timestamptz) from public, anon, authenticated;

-- Calls the remove-old-flyers Edge Function. The URL and the shared secret are read from Vault
-- when the job runs; neither is stored here (docs/DEPLOY.md, "Remove old flyers"). The secret is
-- the same FUNCTION_SECRET the reminders use, so it is read from the same Vault entry.
create function public.call_remove_old_flyers()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  function_url text;
  function_secret text;
begin
  select decrypted_secret into function_url
    from vault.decrypted_secrets
    where name = 'flyer_cleanup_function_url';
  select decrypted_secret into function_secret
    from vault.decrypted_secrets
    where name = 'reminders_function_secret';

  if function_url is null or function_secret is null then
    raise warning 'remove-old-flyers not called: Vault secrets flyer_cleanup_function_url and reminders_function_secret are not both set';
    return;
  end if;

  perform net.http_post(
    url := function_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-function-secret', function_secret
    ),
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function public.call_remove_old_flyers() from public, anon, authenticated;

select cron.schedule(
  'remove-old-flyers-daily',
  '0 7,8 * * *',
  $job$select public.call_remove_old_flyers() where public.is_flyer_cleanup_hour()$job$
);
