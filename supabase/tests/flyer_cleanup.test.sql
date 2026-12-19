-- Flyer cleanup: which events and folders are due, clearing only the flyer that was read, who can
-- call it, the daily job, and that nothing but the flyer leaves the event. The files themselves
-- are removed by the remove-old-flyers Edge Function through the Storage API (its Deno tests).
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set hal '''00000000-0000-0000-0000-0000000000a5'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set org_b '''00000000-0000-0000-0000-0000000000f2'''
\set cat '''00000000-0000-0000-0000-0000000000c1'''
-- Events: ended 31 days ago with a flyer and a replaced file; ended 29 days ago; ended 31 days ago
-- with no flyer but a leftover file; ended 40 days ago with nothing; still to come; moved to B.
\set old '''00000000-0000-0000-0000-0000000000e1'''
\set recent '''00000000-0000-0000-0000-0000000000e2'''
\set leftover '''00000000-0000-0000-0000-0000000000e3'''
\set bare '''00000000-0000-0000-0000-0000000000e4'''
\set future '''00000000-0000-0000-0000-0000000000e5'''
\set moved '''00000000-0000-0000-0000-0000000000e6'''
-- Folders with no event: one untouched for two days, one written an hour ago.
\set gone '''00000000-0000-0000-0000-0000000000e9'''
\set fresh '''00000000-0000-0000-0000-0000000000e8'''

select no_plan();

grant usage on schema tests to service_role;

-- Everything after this call runs as the Edge Function does: with the service role.
create function tests.act_as_service_role()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end;
$$;

-- The flyer path of a file in an event's folder under organization A.
create function tests.in_a(event_id uuid, file text)
returns text
language sql
immutable
as $$
  select '00000000-0000-0000-0000-0000000000f1/' || event_id || '/' || file;
$$;

-- What the cleanup would do about this test's events and folders, and nothing else in the database.
create function tests.candidates()
returns table (event_id uuid, flyer_path text, paths text[])
language sql
as $$
  select candidate.event_id, candidate.flyer_path, candidate.paths
  from public.flyer_cleanup_candidates(1000) as candidate
  where candidate.event_id::text like '00000000-0000-0000-0000-0000000000e_'
    or candidate.paths[1] like '00000000-0000-0000-0000-0000000000f_/%'
    or candidate.paths[1] like 'not-an-id/%';
$$;

-- Structure -------------------------------------------------------------------------------------

select function_privs_are(
  'public', fn, args, rolname, '{}'::text[], rolname || ' cannot call ' || fn || '()'
)
from (
  values
    ('flyer_retention', array[]::text[]),
    ('flyer_cleanup_candidates', array['integer']),
    ('clear_event_flyer', array['uuid', 'text']),
    ('is_flyer_cleanup_hour', array['timestamp with time zone']),
    ('call_remove_old_flyers', array[]::text[])
) as helper (fn, args)
cross join (values ('anon'), ('authenticated')) as r (rolname);

select ok(
  has_function_privilege('service_role', fn, 'execute'), 'the service role can call ' || fn
)
from (
  values
    ('public.flyer_retention()'),
    ('public.flyer_cleanup_candidates(integer)'),
    ('public.clear_event_flyer(uuid, text)')
) as helper (fn);

select is(
  (select proconfig from pg_catalog.pg_proc where oid = fn::regprocedure),
  array['search_path=""'],
  fn || ' has a fixed, empty search_path'
)
from (
  values
    ('public.flyer_retention()'),
    ('public.flyer_cleanup_candidates(integer)'),
    ('public.clear_event_flyer(uuid, text)'),
    ('public.is_flyer_cleanup_hour(timestamptz)'),
    ('public.call_remove_old_flyers()')
) as helper (fn);

select isnt_definer(
  'public', 'flyer_cleanup_candidates', array['integer'],
  'flyer_cleanup_candidates() runs with the caller''s rights'
);
select isnt_definer(
  'public', 'clear_event_flyer', array['uuid', 'text'],
  'clear_event_flyer() runs with the caller''s rights'
);

select is(public.flyer_retention(), interval '30 days', 'flyers are kept 30 days after the end');

-- People, organizations, events and files --------------------------------------------------------
-- Hal hosts every event. Uma went to the old one, and Hal verified it, which earned her a badge.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:hal, 'hal@example.test', '{"name": "Hal Host"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key) values
  (:org_a, 'Test Org A', 'A event', 'teal'),
  (:org_b, 'Test Org B', 'B event', 'slate');
insert into public.memberships (organization_id, user_id) values (:org_a, :hal), (:org_b, :hal);
insert into public.categories (id, slug, name) values (:cat, 'test-category', 'Test category');

-- Every event starts in progress, so the verification below is in its window; then times move.
insert into public.events (
  id, organization_id, title, category_id, location, starts_at, ends_at,
  flyer_path, flyer_width, flyer_height
)
values
  (:old, :org_a, 'A old', :cat, 'Test room', now() - interval '1 hour', now() + interval '1 hour',
   tests.in_a(:old, 'current.webp'), 800, 1000),
  (:recent, :org_a, 'A recent', :cat, 'Test room', now() - interval '1 hour', now() + interval '1 hour',
   tests.in_a(:recent, 'current.webp'), 800, 1000),
  (:leftover, :org_a, 'A leftover', :cat, 'Test room', now() - interval '1 hour', now() + interval '1 hour',
   null, null, null),
  (:bare, :org_a, 'A bare', :cat, 'Test room', now() - interval '1 hour', now() + interval '1 hour',
   null, null, null),
  (:future, :org_a, 'A future', :cat, 'Test room', now() - interval '1 hour', now() + interval '1 hour',
   tests.in_a(:future, 'current.webp'), 800, 1000),
  (:moved, :org_b, 'B moved', :cat, 'Test room', now() - interval '1 hour', now() + interval '1 hour',
   tests.in_a(:moved, 'current.webp'), 800, 1000);
insert into public.event_hosts (event_id, user_id)
select id, :hal from public.events where id::text like '00000000-0000-0000-0000-0000000000e_';
update public.events set status = 'published'
where id::text like '00000000-0000-0000-0000-0000000000e_';
insert into public.rsvps (event_id, user_id) values (:old, :uma);

select tests.act_as(:hal);
insert into public.attendance_verifications (event_id, user_id) values (:old, :uma);
select tests.act_as_owner();

update public.events
set starts_at = now() - make_interval(days => days_ago, hours => 2),
  ends_at = now() - make_interval(days => days_ago)
from (
  values (:old::uuid, 31), (:recent::uuid, 29), (:leftover::uuid, 31), (:bare::uuid, 40),
    (:future::uuid, -2), (:moved::uuid, 31)
) as ago (id, days_ago)
where events.id = ago.id;

insert into storage.buckets (id, name) values ('test-other', 'test-other');
insert into storage.objects (bucket_id, name, created_at, updated_at)
select bucket, path, now() - age, now() - age
from (
  values
    ('flyers', tests.in_a(:old, 'current.webp'), interval '40 days'),
    ('flyers', tests.in_a(:old, 'replaced.webp'), interval '45 days'),
    ('flyers', tests.in_a(:recent, 'current.webp'), interval '40 days'),
    ('flyers', tests.in_a(:leftover, 'leftover.webp'), interval '40 days'),
    ('flyers', tests.in_a(:future, 'current.webp'), interval '1 day'),
    -- The event moved to B, its flyer stayed in A's folder.
    ('flyers', tests.in_a(:moved, 'current.webp'), interval '40 days'),
    ('flyers', tests.in_a(:gone, 'one.webp'), interval '3 days'),
    ('flyers', tests.in_a(:gone, 'two.webp'), interval '2 days'),
    ('flyers', tests.in_a(:fresh, 'new.webp'), interval '1 hour'),
    ('flyers', 'not-an-id/old.webp', interval '90 days'),
    ('test-other', tests.in_a(:old, 'other.webp'), interval '90 days')
) as file (bucket, path, age);

-- What is due -------------------------------------------------------------------------------------

select tests.act_as_service_role();

select set_eq(
  'select * from tests.candidates()',
  format(
    $$
      values
        (%1$L::uuid, %2$L::text, array[%2$L, %3$L]),
        (%4$L, null, array[%5$L]),
        (%6$L, %7$L, array[%7$L]),
        (null, null, array[%8$L, %9$L])
    $$,
    :old, tests.in_a(:old, 'current.webp'), tests.in_a(:old, 'replaced.webp'),
    :leftover, tests.in_a(:leftover, 'leftover.webp'),
    :moved, tests.in_a(:moved, 'current.webp'),
    tests.in_a(:gone, 'one.webp'), tests.in_a(:gone, 'two.webp')
  ),
  'the service role gets exactly the events and folders that are due, with every file to remove'
);

select ok(
  exists (select 1 from tests.candidates() where event_id = :old),
  'an event that ended 31 days ago with a flyer is a candidate'
);
select ok(
  (select paths @> array[tests.in_a(:old, 'replaced.webp')]
   from tests.candidates() where event_id = :old),
  'files left behind by a replaced flyer are swept with it'
);
select ok(
  not exists (select 1 from tests.candidates() where event_id = :recent),
  'an event that ended 29 days ago is not a candidate'
);
select ok(
  exists (select 1 from tests.candidates() where event_id = :leftover and flyer_path is null),
  'an event with no flyer_path but a leftover file is a candidate'
);
select ok(
  not exists (select 1 from tests.candidates() where event_id in (:bare, :future)),
  'an old event with nothing stored, and an event still to come, are not candidates'
);
select ok(
  exists (select 1 from tests.candidates() where event_id = :moved),
  'an event moved to another organization takes its old folder along'
);
select ok(
  exists (
    select 1 from tests.candidates()
    where event_id is null and paths[1] = tests.in_a(:gone, 'one.webp')
  ),
  'a folder with no event is a candidate after one day'
);
select ok(
  not exists (
    select 1 from tests.candidates() where tests.in_a(:fresh, 'new.webp') = any (paths)
  ),
  'a folder with no event written less than a day ago is not a candidate'
);
select ok(
  not exists (
    select 1 from tests.candidates()
    where 'not-an-id/old.webp' = any (paths) or tests.in_a(:old, 'other.webp') = any (paths)
  ),
  'files in another form or another bucket are never candidates'
);
select is(
  (select count(*) from public.flyer_cleanup_candidates(2)), 2::bigint,
  'max_events caps the rows of one run'
);
select is_empty(
  'select * from public.flyer_cleanup_candidates(0)', 'a cap of zero returns nothing'
);

-- Who can call it -------------------------------------------------------------------------------

select tests.act_as_owner();

create function tests.denied(person text)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as_cast(person);
  return next throws_ok(
    'select * from public.flyer_cleanup_candidates()', '42501', null,
    person || ' cannot list the candidates'
  );
  return next throws_ok(
    format('select public.clear_event_flyer(%L, %L)',
      '00000000-0000-0000-0000-0000000000e1',
      tests.in_a('00000000-0000-0000-0000-0000000000e1', 'current.webp')),
    '42501', null, person || ' cannot clear a flyer'
  );
  return next throws_ok(
    'select public.flyer_retention()', '42501', null, person || ' cannot call flyer_retention()'
  );
  return next throws_ok(
    'select public.call_remove_old_flyers()', '42501', null,
    person || ' cannot start the cleanup'
  );
  perform tests.act_as_owner();
end;
$$;

select tests.denied('visitor');
select tests.denied('user');
select tests.denied('admin');

-- Nothing changed by the attempts above.
select is(
  (select flyer_path from public.events where id = :old), tests.in_a(:old, 'current.webp'),
  'the denied calls left the flyer in place'
);

-- Clearing --------------------------------------------------------------------------------------
-- What must survive the cleanup, recorded before it.

create table tests.kept_event as
select id, organization_id, title, description, category_id, location, starts_at, ends_at, status,
  going_count, created_by, created_at
from public.events where id = :old;
create table tests.kept_rsvps as select * from public.rsvps where event_id = :old;
create table tests.kept_verifications as
select * from public.attendance_verifications where event_id = :old;
create table tests.kept_badges as select * from public.user_badges where user_id = :uma;

select isnt_empty('select * from tests.kept_rsvps', 'the old event has an RSVP');
select isnt_empty('select * from tests.kept_verifications', 'the old event has a verification');
select isnt_empty('select * from tests.kept_badges', 'that verification earned a badge');

-- The flyer is replaced after the cleanup read it.
update public.events
set flyer_path = tests.in_a(:old, 'newer.webp'), flyer_width = 600, flyer_height = 900
where id = :old;

select tests.act_as_service_role();

select is(
  public.clear_event_flyer(:old, tests.in_a(:old, 'current.webp')), false,
  'clear does nothing when flyer_path changed since it was read'
);
select results_eq(
  format('select flyer_path, flyer_width, flyer_height from public.events where id = %L', :old),
  format('values (%L::text, 600, 900)', tests.in_a(:old, 'newer.webp')),
  'the newer flyer is untouched'
);
select is(
  public.clear_event_flyer(:recent, tests.in_a(:recent, 'current.webp')), false,
  'clear does nothing for an event still within retention'
);
select is(
  (select flyer_path from public.events where id = :recent), tests.in_a(:recent, 'current.webp'),
  'that flyer stays'
);
select is(
  public.clear_event_flyer(:old, null), false, 'clear does nothing without an expected path'
);

select is(
  public.clear_event_flyer(:old, tests.in_a(:old, 'newer.webp')), true,
  'clear takes the flyer off when the path is the one read'
);
select results_eq(
  format('select flyer_path, flyer_width, flyer_height from public.events where id = %L', :old),
  'values (null::text, null::integer, null::integer)',
  'path, width and height are all cleared'
);
select ok(
  exists (
    select 1 from tests.candidates()
    where event_id = :old and flyer_path is null and cardinality(paths) = 2
  ),
  'until its files are removed, the event stays a candidate, so the next run finishes the job'
);

select tests.act_as_owner();

select set_eq(
  format(
    $$
      select id, organization_id, title, description, category_id, location, starts_at, ends_at,
        status, going_count, created_by, created_at
      from public.events where id = %L
    $$,
    :old
  ),
  'select * from tests.kept_event',
  'after cleanup the event is unchanged apart from its flyer'
);
select set_eq(
  format('select * from public.rsvps where event_id = %L', :old),
  'select * from tests.kept_rsvps',
  'after cleanup its RSVPs are unchanged'
);
select set_eq(
  format('select * from public.attendance_verifications where event_id = %L', :old),
  'select * from tests.kept_verifications',
  'after cleanup its verifications are unchanged'
);
select set_eq(
  format('select * from public.user_badges where user_id = %L', :uma),
  'select * from tests.kept_badges',
  'after cleanup the badges are unchanged'
);

-- Schedule --------------------------------------------------------------------------------------

select is(
  (select schedule from cron.job where jobname = 'remove-old-flyers-daily'),
  '0 7,8 * * *',
  'the cleanup job fires at 07:00 and 08:00 UTC'
);
select is(
  (select command from cron.job where jobname = 'remove-old-flyers-daily'),
  'select public.call_remove_old_flyers() where public.is_flyer_cleanup_hour()',
  'the job only calls the scheduler function, in the cleanup hour'
);
select ok(
  (select active from cron.job where jobname = 'remove-old-flyers-daily'),
  'the cleanup job is active'
);
select ok(
  not (
    select command like '%http%' or command like '%secret%'
    from cron.job where jobname = 'remove-old-flyers-daily'
  ),
  'the job text holds no URL or secret'
);

select is(public.is_flyer_cleanup_hour(instant), expected, description)
from (
  values
    (timestamptz '2026-12-19 08:00+00', true, '08:00 UTC is 03:00 on campus in winter'),
    (timestamptz '2026-12-19 07:00+00', false, '07:00 UTC is 02:00 on campus in winter'),
    (timestamptz '2026-07-01 07:30+00', true, '07:30 UTC is 03:30 on campus in summer'),
    (timestamptz '2026-07-01 08:00+00', false, '08:00 UTC is 04:00 on campus in summer')
) as example (instant, expected, description);
select ok(
  bool_and(
    public.is_flyer_cleanup_hour(day + interval '7 hours')::integer
      + public.is_flyer_cleanup_hour(day + interval '8 hours')::integer = 1
  ),
  'exactly one of the two firings runs on every day of two years, daylight saving included'
)
from generate_series(
  timestamptz '2026-01-01 00:00+00', timestamptz '2027-12-31 00:00+00', interval '1 day'
) as day;

-- Without Vault secrets the function warns and returns instead of failing the job.
select lives_ok(
  'select public.call_remove_old_flyers()',
  'the scheduler function does nothing, without error, when the Vault secrets are missing'
);

select * from finish();
rollback;
