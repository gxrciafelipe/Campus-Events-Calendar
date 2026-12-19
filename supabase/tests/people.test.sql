-- Other people's profiles: a signed-in user reads one person's display name by id, and their
-- attended events and badges only while that person shows them. Visitors get nothing, and the
-- tables behind it stay closed to other users.
begin;

\set with_fixtures 1
\ir fixtures.sql

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select has_column('public', 'profiles', 'show_attended', 'profiles has show_attended');
select col_type_is('public', 'profiles', 'show_attended', 'boolean', 'show_attended is a boolean');
select col_not_null('public', 'profiles', 'show_attended', 'show_attended is never null');
select col_default_is('public', 'profiles', 'show_attended', 'false', 'show_attended is off by default');

select table_privs_are(
  'public', 'profiles', 'authenticated', array['SELECT'],
  'authenticated still has only SELECT on the whole of profiles'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.profiles'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array['authenticated display_name UPDATE', 'authenticated show_attended UPDATE'],
  'clients write only the display name and the setting'
);

select is_definer('public', fn, array['uuid'], fn || '() is security definer')
from unnest(array['person_profile', 'person_attended_events', 'person_badges']) as fn;
select volatility_is('public', fn, array['uuid'], 'stable', fn || '() is stable')
from unnest(array['person_profile', 'person_attended_events', 'person_badges']) as fn;
select is(
  (select proconfig from pg_catalog.pg_proc where oid = ('public.' || fn || '(uuid)')::regprocedure),
  array['search_path=""'],
  fn || '() has a fixed, empty search_path'
)
from unnest(array['person_profile', 'person_attended_events', 'person_badges']) as fn;
select function_privs_are(
  'public', fn, array['uuid'], 'anon', '{}'::text[], 'anon cannot call ' || fn || '()'
)
from unnest(array['person_profile', 'person_attended_events', 'person_badges']) as fn;
select function_privs_are(
  'public', fn, array['uuid'], 'authenticated', array['EXECUTE'],
  'authenticated can call ' || fn || '()'
)
from unnest(array['person_profile', 'person_attended_events', 'person_badges']) as fn;

-- What comes back is the page and nothing else: no email, role or RSVP.
select is(
  pg_catalog.pg_get_function_result('public.person_profile(uuid)'::regprocedure),
  'TABLE(id uuid, display_name text, show_attended boolean)',
  'person_profile() returns the id, name and setting only'
);
select is(
  pg_catalog.pg_get_function_result('public.person_attended_events(uuid)'::regprocedure),
  'TABLE(event_id uuid, title text, starts_at timestamp with time zone, ends_at timestamp with time zone)',
  'person_attended_events() returns each event''s id, title and dates only'
);
select is(
  pg_catalog.pg_get_function_result('public.person_badges(uuid)'::regprocedure),
  'TABLE(badge_id uuid, name text, threshold integer, awarded_at timestamp with time zone)',
  'person_badges() returns each badge''s name, threshold and date only'
);

-- People and events -----------------------------------------------------------------------------
-- The shared cast, plus Sam, a student in no organization who is going to A's published event.
-- That event is under way, a host checked Sam in, and so Sam holds the first badge. Sam was also
-- recorded at A's draft, which nobody outside A can see.

select tests.create_cast();
select tests.create_user(tests.id('student'), 'sam@example.test', '{"name": "Sam Student"}');
update public.events
set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour'
where id in (tests.id('published event'), tests.id('draft event'));
insert into public.rsvps (event_id, user_id)
values (tests.id('published event'), tests.id('student'));
insert into public.attendance_verifications (event_id, user_id, verified_by) values
  (tests.id('published event'), tests.id('student'), tests.id('host')),
  (tests.id('draft event'), tests.id('student'), tests.id('co-host in A and B'));

select is(
  (select show_attended from public.profiles where id = tests.id('student')),
  false,
  'a new account does not show its attended events'
);
select results_eq(
  $$ select b.slug from public.user_badges as h join public.badges as b on b.id = h.badge_id
     where h.user_id = tests.id('student') $$,
  array['attended-1'],
  'the student holds the first badge'
);

-- What each column sees of the student's profile.
create function tests.sees_name(who text)
returns text
language plpgsql
as $$
declare
  result text;
begin
  perform tests.act_as_cast(who);
  select display_name into result from public.person_profile(tests.id('student'));
  perform tests.act_as_owner();
  return result;
end;
$$;

create function tests.sees_attended(who text)
returns text[]
language plpgsql
as $$
declare
  result text[];
begin
  perform tests.act_as_cast(who);
  select coalesce(array_agg(title order by starts_at desc), '{}')
  into result
  from public.person_attended_events(tests.id('student'));
  perform tests.act_as_owner();
  return result;
end;
$$;

create function tests.sees_badges(who text)
returns text[]
language plpgsql
as $$
declare
  result text[];
begin
  perform tests.act_as_cast(who);
  select coalesce(array_agg(name order by threshold), '{}')
  into result
  from public.person_badges(tests.id('student'));
  perform tests.act_as_owner();
  return result;
end;
$$;

-- Hidden, as it is by default ---------------------------------------------------------------------

select is(tests.sees_name(who), 'Sam Student', who || ' reads the student''s name')
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;
select tests.act_as(tests.id('user'));
select results_eq(
  format('select display_name, show_attended from public.person_profile(%L)', tests.id('student')),
  $$ values ('Sam Student'::text, false) $$,
  'the profile says the attended events are hidden'
);
select tests.act_as_owner();

select is(tests.sees_attended(who), '{}'::text[], who || ' gets no attended events while hidden')
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;
select is(tests.sees_badges(who), '{}'::text[], who || ' gets no badges while hidden')
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;

select tests.act_as_visitor();
select throws_ok(
  format('select * from public.person_profile(%L)', tests.id('student')),
  '42501', null, 'visitor cannot read a name'
);
select throws_ok(
  format('select * from public.person_attended_events(%L)', tests.id('student')),
  '42501', null, 'visitor cannot read attended events'
);
select throws_ok(
  format('select * from public.person_badges(%L)', tests.id('student')),
  '42501', null, 'visitor cannot read badges'
);
select tests.act_as_owner();

select tests.act_as(tests.id('user'));
select is_empty(
  'select * from public.person_profile(''00000000-0000-0000-0000-0000000000ff'')',
  'an unknown id has no profile'
);
select is_empty(
  'select * from public.person_profile(null)', 'no id, no profile: users cannot be listed'
);
select tests.act_as_owner();

-- Changing the setting ----------------------------------------------------------------------------

select tests.act_as(tests.id('user'));
select is_empty(
  format(
    'update public.profiles set show_attended = true where id = %L returning id',
    tests.id('student')
  ),
  'user cannot turn on another person''s setting'
);
select tests.act_as(tests.id('admin'));
select is_empty(
  format(
    'update public.profiles set show_attended = true where id = %L returning id',
    tests.id('student')
  ),
  'admin cannot turn on another person''s setting through the API'
);
select tests.act_as_visitor();
select throws_ok(
  format('update public.profiles set show_attended = true where id = %L', tests.id('student')),
  '42501', null, 'visitor cannot change anyone''s setting'
);
select tests.act_as_owner();
select is(
  (select show_attended from public.profiles where id = tests.id('student')),
  false,
  'the student''s setting is still off'
);

select tests.act_as(tests.id('student'));
select lives_ok(
  format('update public.profiles set show_attended = true where id = %L', tests.id('student')),
  'the student turns on their own setting'
);
select tests.act_as_owner();
select is(
  (select show_attended from public.profiles where id = tests.id('student')),
  true,
  'the setting is stored'
);

-- Shown -------------------------------------------------------------------------------------------

select is(
  tests.sees_attended(who), array['A published event'],
  who || ' reads the attended events once shown, without the draft'
)
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;
select is(
  tests.sees_badges(who), array['First event'], who || ' reads the badges once shown'
)
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;

select tests.act_as(tests.id('member of B'));
select results_eq(
  format(
    'select event_id, starts_at from public.person_attended_events(%L)', tests.id('student')
  ),
  format(
    'select id, starts_at from public.events where id = %L', tests.id('published event')
  ),
  'each attended event comes with its id and date'
);
select tests.act_as_owner();

select tests.act_as_visitor();
select throws_ok(
  format('select * from public.person_attended_events(%L)', tests.id('student')),
  '42501', null, 'visitor still cannot read attended events once shown'
);
select throws_ok(
  format('select * from public.person_badges(%L)', tests.id('student')),
  '42501', null, 'visitor still cannot read badges once shown'
);
select tests.act_as_owner();

-- The tables stay closed, shown or not. Member of A is left out: they manage A's event, and so
-- read its attendance (matrix row 7).
select tests.act_as(tests.id('user'));
select is_empty(
  format('select email from public.profiles where id = %L', tests.id('student')),
  'user cannot read the student''s email'
);
select is_empty(
  format('select event_id from public.rsvps where user_id = %L', tests.id('student')),
  'user cannot read the student''s RSVPs'
);
select is_empty(
  format(
    'select event_id from public.attendance_verifications where user_id = %L', tests.id('student')
  ),
  'user cannot read the student''s attendance rows'
);
select is_empty(
  format('select badge_id from public.user_badges where user_id = %L', tests.id('student')),
  'user cannot read the student''s badge rows'
);
select results_eq(
  'select id from public.profiles',
  array[tests.id('user')],
  'user still reads no profile row but their own'
);
select tests.act_as(tests.id('member of B'));
select is_empty(
  format('select event_id from public.rsvps where user_id = %L', tests.id('student')),
  'member of another organization cannot read the student''s RSVPs'
);
select is_empty(
  format(
    'select event_id from public.attendance_verifications where user_id = %L', tests.id('student')
  ),
  'member of another organization cannot read the student''s attendance rows'
);
select tests.act_as_owner();

-- Hidden again ------------------------------------------------------------------------------------

select tests.act_as(tests.id('student'));
select lives_ok(
  format('update public.profiles set show_attended = false where id = %L', tests.id('student')),
  'the student turns their setting off'
);
select tests.act_as_owner();

select is(tests.sees_attended(who), '{}'::text[], who || ' gets no attended events once hidden again')
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;
select is(tests.sees_badges(who), '{}'::text[], who || ' gets no badges once hidden again')
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;
select is(tests.sees_name(who), 'Sam Student', who || ' still reads the name')
from unnest(array['user', 'member of B']) as who;

select * from finish();

rollback;
