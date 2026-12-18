-- Event reports: people report events they can see, as themselves; only the admin reads and
-- resolves them, and nobody reads their own back.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set ana '''00000000-0000-0000-0000-0000000000a2'''
\set bob '''00000000-0000-0000-0000-0000000000a3'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set hal '''00000000-0000-0000-0000-0000000000a5'''
\set uli '''00000000-0000-0000-0000-0000000000a6'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set org_b '''00000000-0000-0000-0000-0000000000f2'''
\set cat '''00000000-0000-0000-0000-0000000000c1'''
\set a_draft '''00000000-0000-0000-0000-0000000000e1'''
\set a_pub '''00000000-0000-0000-0000-0000000000e2'''
\set a_cancelled '''00000000-0000-0000-0000-0000000000e3'''
\set b_pub '''00000000-0000-0000-0000-0000000000e6'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select col_is_pk('public', 'event_reports', 'id', 'a report has its own id');
select ok(
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.event_reports'::regclass),
  'RLS is on'
);
select table_privs_are(
  'public', 'event_reports', 'anon', '{}'::text[], 'anon has no table privileges'
);
select table_privs_are(
  'public', 'event_reports', 'authenticated', array['SELECT'],
  'authenticated has only SELECT on the whole table'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.event_reports'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array[
    'authenticated event_id INSERT',
    'authenticated reason INSERT',
    'authenticated resolved_at UPDATE'
  ],
  'clients name the event and the reason, and only resolved_at can change'
);
select is(
  (select proconfig from pg_catalog.pg_proc
   where oid = 'public.stamp_event_report_resolution()'::regprocedure),
  array['search_path=""'],
  'stamp_event_report_resolution() has a fixed, empty search_path'
);
select function_privs_are(
  'public', 'stamp_event_report_resolution', array[]::text[], 'authenticated', '{}'::text[],
  'nobody signed in can call the trigger function'
);

-- People, organizations and events ---------------------------------------------------------------
-- Ana and Hal are in A, and Hal hosts its events. Bob is in B. Uma and Uli are in none.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:uli, 'uli@example.test', '{"name": "Uli User"}');
select tests.create_user(:ana, 'ana@example.test', '{"name": "Ana Member"}');
select tests.create_user(:hal, 'hal@example.test', '{"name": "Hal Host"}');
select tests.create_user(:bob, 'bob@example.test', '{"name": "Bob Member"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key) values
  (:org_a, 'Test Org A', 'A event', 'teal'),
  (:org_b, 'Test Org B', 'B event', 'slate');
insert into public.memberships (organization_id, user_id)
values (:org_a, :ana), (:org_a, :hal), (:org_b, :bob);
insert into public.categories (id, slug, name) values (:cat, 'test-category', 'Test category');

insert into public.events (id, organization_id, title, category_id, location, starts_at, ends_at)
select
  event.id, event.organization_id, event.title, :cat, 'Test room',
  now() + interval '1 day', now() + interval '1 day 2 hours'
from (
  values
    (:a_draft::uuid, :org_a::uuid, 'A draft'),
    (:a_pub, :org_a, 'A published'),
    (:a_cancelled, :org_a, 'A cancelled'),
    (:b_pub, :org_b, 'B published')
) as event (id, organization_id, title);

insert into public.event_hosts (event_id, user_id) values
  (:a_draft, :hal), (:a_pub, :hal), (:a_cancelled, :hal), (:b_pub, :bob);
update public.events set status = 'published' where id in (:a_pub, :b_pub);
update public.events set status = 'cancelled' where id = :a_cancelled;

create function tests.report(event uuid, reason text default 'The time on this event is wrong.')
returns text
language sql
as $$
  select format(
    'insert into public.event_reports (event_id, reason) values (%L, %L)', event, reason
  );
$$;

-- User: reporting ---------------------------------------------------------------------------------

select tests.act_as(:uma);

select lives_ok(tests.report(:a_pub), 'user can report a published event');
select lives_ok(tests.report(:a_cancelled), 'user can report a cancelled event');
select throws_ok(
  tests.report(:a_pub, 'Another reason for the same event.'), '23505', null,
  'user cannot send a second open report about the same event'
);
select throws_ok(
  tests.report(:a_draft), '42501', null, 'user cannot report a draft they cannot see'
);
select throws_ok(
  tests.report(gen_random_uuid()), '42501', null, 'user cannot report an event that does not exist'
);
select throws_ok(
  format(
    'insert into public.event_reports (event_id, reporter_id, reason) values (%L, %L, %L)',
    :b_pub, :uli, 'Reporting in someone else''s name.'
  ),
  '42501', null, 'user cannot report in someone else''s name'
);
select throws_ok(
  format(
    'insert into public.event_reports (event_id, reason, created_at) values (%L, %L, %L)',
    :b_pub, 'Choosing when I reported this.', '2000-01-01'
  ),
  '42501', null, 'user cannot choose when they reported'
);
select throws_ok(
  format(
    'insert into public.event_reports (event_id, reason, resolved_at) values (%L, %L, now())',
    :b_pub, 'Sending a report already resolved.'
  ),
  '42501', null, 'user cannot send a report already resolved'
);

-- The reason ---------------------------------------------------------------------------------------

select throws_ok(
  tests.report(:b_pub, reason), '23514', null, 'a reason is refused when ' || what
)
from (
  values
    ('Too short', 'it has fewer than 10 characters'),
    (repeat('x', 501), 'it has more than 500 characters'),
    ('  Starts with spaces', 'it starts with a space'),
    ('Ends with a line break' || E'\n', 'it ends with a line break')
) as refused (reason, what);
select lives_ok(
  tests.report(:b_pub, repeat('x', 10)), 'a reason of exactly 10 characters is accepted'
);

select tests.act_as(:uli);
select lives_ok(
  tests.report(:b_pub, repeat('x', 500)), 'a reason of exactly 500 characters is accepted'
);
select lives_ok(
  tests.report(:a_pub, 'Line one of the reason.' || E'\n' || 'Line two.'),
  'a reason may have line breaks inside it'
);

select tests.act_as_owner();
select results_eq(
  format(
    'select reporter_id, created_at = now(), resolved_at is null from public.event_reports
     where event_id = %L and reporter_id = %L',
    :a_pub, :uma
  ),
  format('values (%L::uuid, true, true)', :uma),
  'the database fills the reporter and the time, and the report starts open'
);

-- Everyone else who is signed in reports too ------------------------------------------------------

create function tests.check_reporter(who text, person uuid, event uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);
  return next lives_ok(tests.report(event), who || ' can report an event');
  return next throws_ok(
    tests.report(event), '23505', null, who || ' cannot send a second open report'
  );
  perform tests.act_as_owner();
end;
$$;

select * from tests.check_reporter('member of A', :ana, :a_pub);
select * from tests.check_reporter('host', :hal, :a_pub);
select * from tests.check_reporter('member of B', :bob, :a_pub);
select * from tests.check_reporter('admin', :root, :a_pub);

select tests.act_as(:ana);
select lives_ok(tests.report(:a_draft), 'member of A can report a draft of A, which they can see');
select tests.act_as(:bob);
select throws_ok(tests.report(:a_draft), '42501', null, 'member of B cannot report a draft of A');

-- Visitor -----------------------------------------------------------------------------------------

select tests.act_as_visitor();

select throws_ok(tests.report(:a_pub), '42501', null, 'visitor cannot report an event');
select throws_ok(
  'select * from public.event_reports', '42501', null, 'visitor cannot read reports'
);
select throws_ok(
  'update public.event_reports set resolved_at = now()', '42501', null,
  'visitor cannot resolve reports'
);

-- Who reads the reports ---------------------------------------------------------------------------
-- Sent so far: Uma 3, Uli 2, Ana 2, Hal 1, Bob 1, the admin 1.

select tests.act_as_owner();

create function tests.check_cannot_read(who text, person uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);
  return next is_empty(
    format('select * from public.event_reports where reporter_id = %L', person),
    who || ' cannot read their own reports after sending them'
  );
  return next is_empty('select * from public.event_reports', who || ' cannot read any report');
  perform tests.act_as_owner();
end;
$$;

select * from tests.check_cannot_read('user', :uma);
select * from tests.check_cannot_read('member of A', :ana);
select * from tests.check_cannot_read('host', :hal);
select * from tests.check_cannot_read('member of B', :bob);

select tests.act_as(:root);
select is(
  (select count(*) from public.event_reports), 10::bigint, 'admin reads the reports of everyone'
);
select is(
  (select count(*) from public.event_reports where event_id = :a_draft),
  1::bigint, 'admin reads reports about drafts too'
);

-- Resolving ---------------------------------------------------------------------------------------

select tests.act_as_owner();

create function tests.resolve(event uuid, person uuid)
returns text
language sql
as $$
  select format(
    'update public.event_reports set resolved_at = now() where event_id = %L and reporter_id = %L
     returning id',
    event, person
  );
$$;

create function tests.check_cannot_resolve(who text, person uuid, other uuid, event uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);
  return next is_empty(
    tests.resolve(event, other), who || ' cannot resolve someone else''s report'
  );
  return next is_empty(tests.resolve(event, person), who || ' cannot resolve their own report');
  return next throws_ok(
    'delete from public.event_reports', '42501', null, who || ' cannot delete reports'
  );
  perform tests.act_as_owner();
end;
$$;

select * from tests.check_cannot_resolve('user', :uma, :uli, :a_pub);
select * from tests.check_cannot_resolve('member of A', :ana, :uma, :a_pub);
select * from tests.check_cannot_resolve('host', :hal, :uma, :a_pub);
select * from tests.check_cannot_resolve('member of B', :bob, :uma, :a_pub);
select is(
  (select count(*) from public.event_reports where resolved_at is not null),
  0::bigint, 'every report is still open'
);

select tests.act_as(:root);
select isnt_empty(tests.resolve(:a_pub, :uma), 'admin can resolve a report');
select throws_ok(
  format('update public.event_reports set reason = %L', 'Rewriting the reason.'),
  '42501', null, 'not even the admin can rewrite a reason'
);
select throws_ok(
  'delete from public.event_reports', '42501', null, 'not even the admin deletes reports'
);

select tests.act_as_owner();
select results_eq(
  format(
    'select resolved_at = now() from public.event_reports where event_id = %L and reporter_id = %L',
    :a_pub, :uma
  ),
  array[true], 'a resolved report says when it was resolved'
);

select tests.act_as(:root);
select results_eq(
  format(
    'update public.event_reports set resolved_at = %L where event_id = %L and reporter_id = %L
     returning resolved_at = now()',
    '2000-01-01', :a_pub, :ana
  ),
  array[true], 'the database replaces the time the admin''s device sends with its own'
);
select throws_ok(
  format(
    'update public.event_reports set resolved_at = null where event_id = %L and reporter_id = %L',
    :a_pub, :uma
  ),
  '23514', null, 'a resolved report cannot be reopened'
);
select results_eq(
  format(
    'update public.event_reports set resolved_at = %L where event_id = %L and reporter_id = %L
     returning resolved_at = now()',
    '2099-01-01', :a_pub, :uma
  ),
  array[true], 'resolving a resolved report again keeps the first time'
);

-- Once the earlier report is resolved, the same person can report the event again.
select tests.act_as(:uma);
select lives_ok(
  tests.report(:a_pub, 'It happened again at this event.'),
  'user can report the same event again once the earlier report is resolved'
);
select throws_ok(
  tests.report(:a_pub, 'And again, while that one is open.'), '23505', null,
  'and then has one open report about it again'
);

-- When events and people go -----------------------------------------------------------------------

select tests.act_as_owner();
delete from auth.users where id = :uli;

select is(
  (select count(*) from public.event_reports where reporter_id is null),
  2::bigint, 'the reports of a deleted account stay, without a reporter'
);

select tests.act_as(:root);
select isnt_empty(
  format('delete from public.events where id = %L returning id', :a_pub),
  'admin can delete an event that has reports'
);

select tests.act_as_owner();
select is_empty(
  format('select * from public.event_reports where event_id = %L', :a_pub),
  'the reports go with their event'
);

select * from finish();

rollback;
