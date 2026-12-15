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
