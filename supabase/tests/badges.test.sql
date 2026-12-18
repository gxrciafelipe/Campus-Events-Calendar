-- Badges: everyone reads the catalogue; a person's badges follow their verified attendance, are
-- read by them and the admin only, and are never written by clients.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set hal '''00000000-0000-0000-0000-0000000000a5'''
\set uli '''00000000-0000-0000-0000-0000000000a7'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set cat '''00000000-0000-0000-0000-0000000000c1'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select col_is_pk('public', 'user_badges', array['user_id', 'badge_id'], 'one row per person per badge');
select ok(
  (select bool_and(relrowsecurity) from pg_catalog.pg_class
   where oid in ('public.badges'::regclass, 'public.user_badges'::regclass)),
  'RLS is on for both tables'
);
select table_privs_are(
  'public', 'badges', 'anon', array['SELECT'], 'anon only reads the catalogue'
);
select table_privs_are(
  'public', 'badges', 'authenticated', array['SELECT'], 'authenticated only reads the catalogue'
);
select table_privs_are(
  'public', 'user_badges', 'anon', '{}'::text[], 'anon has no privileges on user_badges'
);
select table_privs_are(
  'public', 'user_badges', 'authenticated', array['SELECT'],
  'authenticated only reads user_badges'
);
select is_empty(
  $$
    select r.rolname, c.relname, a.attname, p.priv
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid in ('public.badges'::regclass, 'public.user_badges'::regclass)
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
  $$,
  'clients write no column of either table'
);

select is_definer('public', fn, args, fn || '() is security definer')
from (
  values ('award_badges', array['uuid']), ('award_badges_on_verification', array[]::text[])
) as helper (fn, args);
select is(
  (select proconfig from pg_catalog.pg_proc where oid = fn::regprocedure),
  array['search_path=""'],
  fn || ' has a fixed, empty search_path'
)
from (
  values ('public.award_badges(uuid)'), ('public.award_badges_on_verification()')
) as helper (fn);
select function_privs_are(
  'public', fn, args, rolname, '{}'::text[], rolname || ' cannot call ' || fn || '()'
)
from (
  values ('award_badges', array['uuid']), ('award_badges_on_verification', array[]::text[])
) as helper (fn, args)
cross join (values ('anon'), ('authenticated')) as r (rolname);
select trigger_is(
  'public', 'attendance_verifications', 'attendance_verifications_award_badges',
  'public', 'award_badges_on_verification',
  'verifications award badges through the trigger'
);

-- The catalogue ---------------------------------------------------------------------------------

select results_eq(
  'select slug, rule_type, threshold from public.badges order by sort_order',
  $$
    values
      ('attended-1'::text, 'verified_count'::text, 1), ('attended-5', 'verified_count', 5),
      ('attended-10', 'verified_count', 10), ('attended-25', 'verified_count', 25),
      ('attended-50', 'verified_count', 50)
  $$,
  'every environment has the attendance badges for 1, 5, 10, 25 and 50 events'
);

select tests.act_as_visitor();
select results_eq(
  'select count(*) from public.badges', array[5::bigint], 'visitor reads the catalogue'
);
select throws_ok(
  'select * from public.user_badges', '42501', null, 'visitor cannot read anyone''s badges'
);

-- People, organization and events ----------------------------------------------------------------
-- Hal hosts six events of A, all in progress. Uma and Uli are going to every one.

select tests.act_as_owner();
select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:uli, 'uli@example.test', '{"name": "Uli User"}');
select tests.create_user(:hal, 'hal@example.test', '{"name": "Hal Host"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key)
values (:org_a, 'Test Org A', 'A event', 'teal');
insert into public.memberships (organization_id, user_id) values (:org_a, :hal);
insert into public.categories (id, slug, name) values (:cat, 'test-category', 'Test category');

insert into public.events (id, organization_id, title, category_id, location, starts_at, ends_at)
select
  ('00000000-0000-0000-0000-0000000000e' || n)::uuid, :org_a, 'A event ' || n, :cat, 'Test room',
  now() - interval '1 hour', now() + interval '1 hour'
from generate_series(1, 6) as n;
insert into public.event_hosts (event_id, user_id)
select id, :hal from public.events where organization_id = :org_a;
update public.events set status = 'published' where organization_id = :org_a;
insert into public.rsvps (event_id, user_id)
select event.id, person
from public.events as event
cross join unnest(array[:uma, :uli]::uuid[]) as person
where event.organization_id = :org_a;

create function tests.event(n integer)
returns uuid
language sql
immutable
as $$
  select ('00000000-0000-0000-0000-0000000000e' || n)::uuid;
$$;
create function tests.verify(event uuid, person uuid)
returns void
language sql
as $$
  insert into public.attendance_verifications (event_id, user_id) values (event, person);
$$;
create function tests.undo(event uuid, person uuid)
returns void
language sql
as $$
  delete from public.attendance_verifications where event_id = event and user_id = person;
$$;
-- The slugs of a person's badges, lowest threshold first. Run as the owner, to see what is stored.
create function tests.badges_of(person uuid)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(badge.slug order by badge.threshold), '{}')
  from public.user_badges as held
  join public.badges as badge on badge.id = held.badge_id
  where held.user_id = person;
$$;

-- Awarding --------------------------------------------------------------------------------------

select is(tests.badges_of(:uma), '{}'::text[], 'nobody holds a badge before attending');

select tests.act_as(:hal);
select tests.verify(tests.event(1), :uma);
select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1'], 'the first verification awards the first badge'
);
select is(tests.badges_of(:uli), '{}'::text[], 'someone else''s verification awards me nothing');

select tests.act_as(:hal);
select tests.verify(tests.event(n), :uma) from generate_series(2, 4) as n;
select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1'], 'the second to fourth verifications award nothing new'
);

select tests.act_as(:hal);
select tests.verify(tests.event(5), :uma);
select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1', 'attended-5'],
  'the fifth verification awards the second badge'
);

select tests.act_as(:hal);
select tests.undo(tests.event(5), :uma);
select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1'], 'undoing one at five removes the second badge'
);

select tests.act_as(:root);
select tests.verify(tests.event(6), :uma);
select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1', 'attended-5'],
  'a verification by the admin awards badges too'
);

select tests.act_as(:hal);
select tests.undo(tests.event(n), :uma) from generate_series(1, 6) as n;
select tests.act_as_owner();
select is(tests.badges_of(:uma), '{}'::text[], 'undoing every verification removes every badge');

select tests.act_as(:hal);
select tests.verify(tests.event(n), :uma) from generate_series(1, 5) as n;
select tests.verify(tests.event(1), :uli);
select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1', 'attended-5'],
  'verified again, the badges come back'
);

select lives_ok(
  format('select public.award_badges(%L)', :uma), 'the owner can award a person again'
);
select is(
  tests.badges_of(:uma), array['attended-1', 'attended-5'], 'awarding again changes nothing'
);

-- Who reads them --------------------------------------------------------------------------------

select tests.act_as(:uma);
select results_eq(
  $$
    select badge.slug
    from public.user_badges as held
    join public.badges as badge on badge.id = held.badge_id
    order by badge.threshold
  $$,
  array['attended-1', 'attended-5'],
  'a person reads their own badges, and only theirs'
);

select tests.act_as(:uli);
select is_empty(
  format('select * from public.user_badges where user_id = %L', :uma),
  'another user cannot read my badges'
);
select tests.act_as(:hal);
select is_empty(
  format('select * from public.user_badges where user_id = %L', :uma),
  'the host who verified me cannot read my badges'
);
select tests.act_as(:root);
select results_eq(
  'select count(*) from public.user_badges', array[3::bigint], 'admin reads everyone''s badges'
);

-- Nobody writes them ----------------------------------------------------------------------------

select tests.act_as_owner();
create function tests.check_no_writes(who text, person uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);
  return next throws_ok(
    format(
      'insert into public.user_badges (user_id, badge_id)
       select %L, id from public.badges where slug = %L',
      person, 'attended-50'
    ),
    '42501', null, who || ' cannot award themselves a badge'
  );
  return next throws_ok(
    format(
      'insert into public.user_badges (user_id, badge_id)
       select %L, id from public.badges where slug = %L',
      '00000000-0000-0000-0000-0000000000a1', 'attended-50'
    ),
    '42501', null, who || ' cannot award someone a badge'
  );
  return next throws_ok(
    'update public.user_badges set awarded_at = now()', '42501', null,
    who || ' cannot edit a badge held'
  );
  return next throws_ok(
    'delete from public.user_badges', '42501', null, who || ' cannot take a badge away'
  );
  return next throws_ok(
    'insert into public.badges (slug, name, description, rule_type, threshold)
     values (''test-badge'', ''Test badge'', ''Test badge.'', ''verified_count'', 2)',
    '42501', null, who || ' cannot add a badge to the catalogue'
  );
  return next throws_ok(
    'update public.badges set threshold = 1', '42501', null,
    who || ' cannot change a badge''s rule'
  );
  return next throws_ok(
    'delete from public.badges', '42501', null, who || ' cannot remove a badge from the catalogue'
  );
  return next throws_ok(
    format('select public.award_badges(%L)', person), '42501', null,
    who || ' cannot run the award directly'
  );
  perform tests.act_as_owner();
end;
$$;

select tests.check_no_writes('user', :uli);
select tests.check_no_writes('person with badges', :uma);
select tests.check_no_writes('host', :hal);
select tests.check_no_writes('admin', :root);

select tests.act_as_visitor();
select throws_ok(
  'insert into public.badges (slug, name, description, rule_type, threshold)
   values (''test-badge'', ''Test badge'', ''Test badge.'', ''verified_count'', 2)',
  '42501', null, 'visitor cannot add a badge to the catalogue'
);
select throws_ok(
  'delete from public.user_badges', '42501', null, 'visitor cannot take a badge away'
);

select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1', 'attended-5'], 'my badges are as they were'
);

-- A rule type without a branch -------------------------------------------------------------------

savepoint unknown_rule;
insert into public.badges (slug, name, description, rule_type, threshold)
values ('test-unknown', 'Test unknown', 'A rule nobody wrote.', 'test_unknown_rule', 1);
select tests.act_as(:hal);
select throws_like(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)',
    tests.event(2), :uli
  ),
  '%rule type "test_unknown_rule"%',
  'a badge whose rule type award_badges() does not know fails loudly'
);
select tests.act_as_owner();
rollback to savepoint unknown_rule;

-- When events and people go ----------------------------------------------------------------------

select tests.act_as(:root);
select isnt_empty(
  format('delete from public.events where id = %L returning id', tests.event(5)),
  'admin can delete an event that awarded badges'
);
select tests.act_as_owner();
select is(
  tests.badges_of(:uma), array['attended-1'],
  'a badge earned only through a deleted event goes with it'
);

delete from auth.users where id = :uma;
select is(tests.badges_of(:uma), '{}'::text[], 'the badges of a deleted account go with it');
select is(tests.badges_of(:uli), array['attended-1'], 'other people keep theirs');

select * from finish();

rollback;
