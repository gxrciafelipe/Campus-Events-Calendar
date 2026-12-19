-- Profiles: sign-up trigger, protected role and email, row visibility.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set ada '''00000000-0000-0000-0000-0000000000a1'''
\set ben '''00000000-0000-0000-0000-0000000000b1'''
\set root '''00000000-0000-0000-0000-0000000000c1'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select is_empty(
  $$
    select c.relname
    from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  $$,
  'every table in public has RLS enabled'
);

select table_privs_are('public', 'profiles', 'anon', '{}'::text[], 'anon has no table privileges');
select table_privs_are(
  'public', 'profiles', 'authenticated', array['SELECT'],
  'authenticated has only SELECT on the whole table'
);
select is_empty(
  $$
    select r.rolname, a.attname, p.priv
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.profiles'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
      and not (
        r.rolname = 'authenticated'
        and a.attname in ('display_name', 'show_attended')
        and p.priv = 'UPDATE'
      )
  $$,
  'display_name and show_attended are the only columns a client role can write'
);

select is_definer('public', 'is_admin', '{}'::name[], 'is_admin() is security definer');
select volatility_is('public', 'is_admin', '{}'::name[], 'stable', 'is_admin() is stable');
select is(
  (select proconfig from pg_catalog.pg_proc where oid = 'public.is_admin()'::regprocedure),
  array['search_path=""'],
  'is_admin() has a fixed, empty search_path'
);
select is(
  (select proconfig from pg_catalog.pg_proc where oid = 'public.handle_new_user()'::regprocedure),
  array['search_path=""'],
  'handle_new_user() has a fixed, empty search_path'
);

-- Sign-up trigger -------------------------------------------------------------------------------

select tests.create_user(:ada, 'ada@example.com', '{"full_name": "Ada Sample", "role": "admin"}');
select tests.create_user(:ben, 'ben@example.com', '{"display_name": "Ben Sample"}');
select tests.create_admin(:root, 'root@example.com', '{"name": "Root Sample"}');

select results_eq(
  format('select display_name, email, role from public.profiles where id = %L', :ada),
  $$ values ('Ada Sample', 'ada@example.com', 'user') $$,
  'sign-up creates a profile with name, email and role user, ignoring a role in the metadata'
);

-- The name each sign-up metadata value ends up as.
create temporary table name_cases (n int primary key, metadata jsonb, expected text, label text);
insert into name_cases values
  (1, '{"display_name": "Cy Sample", "full_name": "Other"}', 'Cy Sample', 'display_name wins'),
  (2, '{"name": "Dee Sample"}', 'Dee Sample', 'name is used when it is the only one'),
  (3, '{"full_name": "  Eli Sample  "}', 'Eli Sample', 'surrounding spaces are trimmed'),
  (4, '{"full_name": "Al"}', 'Al', '2 characters are accepted'),
  (5, jsonb_build_object('full_name', repeat('a', 40)), repeat('a', 40), '40 are accepted'),
  (6, '{"full_name": "A"}', 'New member', '1 character falls back'),
  (7, jsonb_build_object('full_name', repeat('a', 41)), 'New member', '41 characters fall back'),
  (8, '{"full_name": "    "}', 'New member', 'a blank name falls back'),
  (9, '{"full_name": "Two\nLines"}', 'New member', 'a line break falls back'),
  (10, '{}', 'New member', 'no name falls back'),
  (11, null, 'New member', 'no metadata falls back');

select tests.create_user(
  ('00000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid,
  'case' || n || '@example.com',
  metadata
)
from name_cases;

select is(p.display_name, c.expected, 'sign-up name: ' || c.label)
from name_cases c
join public.profiles p on p.email = 'case' || c.n || '@example.com'
order by c.n;

-- Constraints (checked as the owner, so no policy hides them) --------------------------------------

select throws_ok(
  format('update public.profiles set display_name = %L where id = %L', 'A', :ada),
  '23514', null, 'a 1-character name is rejected'
);
select throws_ok(
  format('update public.profiles set display_name = %L where id = %L', repeat('a', 41), :ada),
  '23514', null, 'a 41-character name is rejected'
);
select throws_ok(
  format('update public.profiles set display_name = %L where id = %L', ' Ada ', :ada),
  '23514', null, 'a name with surrounding spaces is rejected'
);
select throws_ok(
  format('update public.profiles set display_name = %L where id = %L', E'Ada\nSample', :ada),
  '23514', null, 'a name with a line break is rejected'
);
select throws_ok(
  format('update public.profiles set role = %L where id = %L', 'owner', :ada),
  '23514', null, 'a role other than user or admin is rejected'
);

-- User ------------------------------------------------------------------------------------------

select tests.act_as(:ada);

select ok(not public.is_admin(), 'is_admin() is false for a user');
select results_eq(
  'select id from public.profiles',
  array[:ada::uuid],
  'user reads their own row and nobody else''s'
);

select lives_ok(
  format('update public.profiles set display_name = %L where id = %L', 'Ada Renamed', :ada),
  'user can update their own display_name'
);
select is(
  (select display_name from public.profiles where id = :ada),
  'Ada Renamed',
  'the new display_name is stored'
);
select throws_ok(
  format('update public.profiles set display_name = %L where id = %L', 'A', :ada),
  '23514', null, 'user cannot set a 1-character name'
);
select throws_ok(
  format('update public.profiles set display_name = %L where id = %L', repeat('a', 41), :ada),
  '23514', null, 'user cannot set a 41-character name'
);
select is_empty(
  format(
    'update public.profiles set display_name = %L where id = %L returning id', 'Hacked', :ben
  ),
  'user cannot update another user''s display_name'
);

select throws_ok(
  format('update public.profiles set role = %L where id = %L', 'admin', :ada),
  '42501', null, 'user cannot update their own role'
);
select throws_ok(
  format('update public.profiles set role = %L where id = %L', 'admin', :ben),
  '42501', null, 'user cannot update another user''s role'
);
select throws_ok(
  format('update public.profiles set email = %L where id = %L', 'new@example.com', :ada),
  '42501', null, 'user cannot update their own email'
);
select throws_ok(
  format('update public.profiles set email = %L where id = %L', 'new@example.com', :ben),
  '42501', null, 'user cannot update another user''s email'
);
select throws_ok(
  format(
    'update public.profiles set display_name = %L, role = %L where id = %L', 'Ada', 'admin', :ada
  ),
  '42501', null, 'user cannot slip a role in with a display_name update'
);
select throws_ok(
  format(
    'insert into public.profiles (id, display_name, email) values (%L, %L, %L)',
    '00000000-0000-0000-0000-0000000000d1', 'Extra', 'extra@example.com'
  ),
  '42501', null, 'user cannot insert a profile'
);
select throws_ok(
  format('delete from public.profiles where id = %L', :ada),
  '42501', null, 'user cannot delete their own profile'
);

-- Admin -----------------------------------------------------------------------------------------

select tests.act_as(:root);

select ok(public.is_admin(), 'is_admin() is true for an admin');
select is(
  (select count(*) from public.profiles where id in (:ada, :ben, :root)),
  3::bigint,
  'admin reads every profile'
);
select is_empty(
  format(
    'update public.profiles set display_name = %L where id = %L returning id', 'Changed', :ben
  ),
  'admin cannot update another user''s display_name'
);
select throws_ok(
  format('update public.profiles set role = %L where id = %L', 'admin', :ben),
  '42501', null, 'admin cannot change a role through the API'
);
select throws_ok(
  format('update public.profiles set email = %L where id = %L', 'new@example.com', :ben),
  '42501', null, 'admin cannot change an email through the API'
);
select throws_ok(
  format('delete from public.profiles where id = %L', :ben),
  '42501', null, 'admin cannot delete a profile'
);

-- Visitor ---------------------------------------------------------------------------------------

select tests.act_as_visitor();

select ok(not public.is_admin(), 'is_admin() is false for a visitor');
select throws_ok(
  'select id from public.profiles', '42501', null, 'visitor cannot read profiles'
);
select throws_ok(
  format('update public.profiles set display_name = %L where id = %L', 'Hacked', :ada),
  '42501', null, 'visitor cannot update a profile'
);
select throws_ok(
  format(
    'insert into public.profiles (id, display_name, email) values (%L, %L, %L)',
    '00000000-0000-0000-0000-0000000000d1', 'Extra', 'extra@example.com'
  ),
  '42501', null, 'visitor cannot insert a profile'
);
select throws_ok(
  'delete from public.profiles', '42501', null, 'visitor cannot delete profiles'
);

-- What was really stored after every attempt -------------------------------------------------------

select tests.act_as_owner();

select results_eq(
  format('select display_name, email, role from public.profiles where id = %L', :ben),
  $$ values ('Ben Sample', 'ben@example.com', 'user') $$,
  'the other user''s row is untouched'
);

delete from auth.users where id = :ben;
select is_empty(
  format('select id from public.profiles where id = %L', :ben),
  'deleting the auth user deletes the profile'
);

select * from finish();

rollback;
