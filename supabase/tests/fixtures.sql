-- Shared helpers for the pgTAP files. Not a test. Include it inside a test's transaction:
--
--   begin;
--   \set with_fixtures 1
--   \ir fixtures.sql
--   select plan(...);
--
-- The helpers live in a `tests` schema that the test's final rollback removes.
-- The test runner also executes this file on its own; it then reports a skip and creates nothing.
\if :{?with_fixtures}
\else
\echo 1..0 # SKIP shared helpers, included by the other test files
\quit
\endif

create schema tests;
grant usage on schema tests to anon, authenticated;

-- Signs up an invented person the way Supabase Auth does (the trigger creates the profile).
create function tests.create_user(
  user_id uuid,
  email text,
  metadata jsonb default '{}'::jsonb
)
returns uuid
language sql
as $$
  insert into auth.users (id, aud, role, email, raw_user_meta_data)
  values (user_id, 'authenticated', 'authenticated', email, metadata)
  returning id;
$$;

-- Same, then promotes the person the way the owner does: by SQL.
create function tests.create_admin(
  user_id uuid,
  email text,
  metadata jsonb default '{}'::jsonb
)
returns uuid
language sql
as $$
  select tests.create_user(user_id, email, metadata);
  update public.profiles set role = 'admin' where id = user_id returning id;
$$;

-- Everything after this call runs as that signed-in user, as it would through the API.
create function tests.act_as(user_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', user_id, 'role', 'authenticated')::text,
    true
  );
  perform set_config('role', 'authenticated', true);
end;
$$;

-- Everything after this call runs as a visitor with no session.
create function tests.act_as_visitor()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end;
$$;

-- Back to the database owner, to set up data or check what was really stored.
create function tests.act_as_owner()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', session_user, true);
end;
$$;

-- The cast of matrix.test.sql --------------------------------------------------------------------
-- One person per column of the permission matrix, around organization A and its events.

-- The id behind a name used below. An unknown name fails, so a typo cannot pass for "no rows".
create function tests.id(name text)
returns uuid
language plpgsql
stable
as $$
declare
  found_id uuid := case name
    when 'user' then '00000000-0000-0000-0000-0000000000a1'
    when 'member of A' then '00000000-0000-0000-0000-0000000000a2'
    when 'member of B' then '00000000-0000-0000-0000-0000000000a3'
    when 'admin' then '00000000-0000-0000-0000-0000000000a4'
    when 'host' then '00000000-0000-0000-0000-0000000000a5'
    when 'co-host in A and B' then '00000000-0000-0000-0000-0000000000a6'
    -- Not created by create_cast(): matrix.test.sql adds them where it needs someone to mark.
    when 'student' then '00000000-0000-0000-0000-0000000000a7'
    when 'organization A' then '00000000-0000-0000-0000-0000000000f1'
    when 'organization B' then '00000000-0000-0000-0000-0000000000f2'
    when 'category' then '00000000-0000-0000-0000-0000000000c1'
    when 'published event' then '00000000-0000-0000-0000-0000000000e1'
    when 'cancelled event' then '00000000-0000-0000-0000-0000000000e2'
    when 'draft event' then '00000000-0000-0000-0000-0000000000e3'
    when 'event without rsvps' then '00000000-0000-0000-0000-0000000000e4'
  end;
begin
  if found_id is null then
    raise exception 'Nothing in the cast is called "%".', name;
  end if;
  return found_id;
end;
$$;

-- Acts as a person in the cast, as the visitor, or as the owner.
create function tests.act_as_cast(name text)
returns void
language plpgsql
as $$
begin
  case name
    when 'visitor' then perform tests.act_as_visitor();
    when 'owner' then perform tests.act_as_owner();
    else perform tests.act_as(tests.id(name));
  end case;
end;
$$;

-- The host hosts A's events, except the draft: it can move to B only if all its hosts are in B, so
-- the co-host has it. Both host the published one, so either can leave. Everyone with an account
-- is going to the published event.
create function tests.create_cast()
returns void
language plpgsql
as $$
begin
  perform tests.create_user(tests.id('user'), 'uma@example.test', '{"name": "Uma User"}');
  perform tests.create_user(tests.id('member of A'), 'ana@example.test', '{"name": "Ana Member"}');
  perform tests.create_user(tests.id('member of B'), 'bob@example.test', '{"name": "Bob Member"}');
  perform tests.create_user(tests.id('host'), 'hal@example.test', '{"name": "Hal Host"}');
  perform tests.create_user(
    tests.id('co-host in A and B'), 'cam@example.test', '{"name": "Cam Both"}'
  );
  perform tests.create_admin(tests.id('admin'), 'root@example.test', '{"name": "Root Admin"}');

  insert into public.organizations (id, name, label, color_key) values
    (tests.id('organization A'), 'Test Org A', 'A event', 'teal'),
    (tests.id('organization B'), 'Test Org B', 'B event', 'slate');
  insert into public.memberships (organization_id, user_id) values
    (tests.id('organization A'), tests.id('member of A')),
    (tests.id('organization A'), tests.id('host')),
    (tests.id('organization A'), tests.id('co-host in A and B')),
    (tests.id('organization B'), tests.id('member of B')),
    (tests.id('organization B'), tests.id('co-host in A and B'));
  insert into public.categories (id, slug, name)
  values (tests.id('category'), 'test-category', 'Test category');

  insert into public.events (id, organization_id, title, category_id, location, starts_at, ends_at)
  select
    tests.id(name), tests.id('organization A'), 'A ' || name, tests.id('category'), 'Test room',
    now() + interval '1 day', now() + interval '1 day 2 hours'
  from unnest(
    array['published event', 'cancelled event', 'draft event', 'event without rsvps']
  ) as name;

  insert into public.event_hosts (event_id, user_id) values
    (tests.id('published event'), tests.id('host')),
    (tests.id('published event'), tests.id('co-host in A and B')),
    (tests.id('cancelled event'), tests.id('host')),
    (tests.id('draft event'), tests.id('co-host in A and B')),
    (tests.id('event without rsvps'), tests.id('host'));
  update public.events set status = 'published'
  where id in (tests.id('published event'), tests.id('event without rsvps'));
  update public.events set status = 'cancelled' where id = tests.id('cancelled event');

  insert into public.rsvps (event_id, user_id)
  select tests.id('published event'), tests.id(name)
  from unnest(
    array['user', 'member of A', 'member of B', 'host', 'co-host in A and B', 'admin']
  ) as name;
end;
$$;
