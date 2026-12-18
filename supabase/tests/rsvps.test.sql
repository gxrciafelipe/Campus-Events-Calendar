-- RSVPs: people answer for themselves, everyone sees the count, only event managers see names.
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
\set a_past '''00000000-0000-0000-0000-0000000000e4'''
\set a_now '''00000000-0000-0000-0000-0000000000e5'''
\set b_pub '''00000000-0000-0000-0000-0000000000e6'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select col_is_pk(
  'public', 'rsvps', array['event_id', 'user_id'], 'one row per person per event'
);
select ok(
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.rsvps'::regclass),
  'RLS is on'
);
select table_privs_are('public', 'rsvps', 'anon', '{}'::text[], 'anon has no table privileges');
select table_privs_are(
  'public', 'rsvps', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole table'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.rsvps'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array['authenticated event_id INSERT', 'authenticated user_id INSERT'],
  'clients can name only the event and the person, and edit nothing'
);

select is_definer(
  'public', 'event_attendees', array['uuid'], 'event_attendees() is security definer'
);
select volatility_is(
  'public', 'event_attendees', array['uuid'], 'stable', 'event_attendees() is stable'
);
select is(
  (select proconfig from pg_catalog.pg_proc
   where oid = 'public.event_attendees(uuid)'::regprocedure),
  array['search_path=""'],
  'event_attendees() has a fixed, empty search_path'
);
select function_privs_are(
  'public', 'event_attendees', array['uuid'], 'anon', '{}'::text[],
  'anon cannot call event_attendees()'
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
  now() + event.starts_in, now() + event.starts_in + interval '2 hours'
from (
  values
    (:a_draft::uuid, :org_a::uuid, 'A draft', interval '1 day'),
    (:a_pub, :org_a, 'A published', interval '2 days'),
    (:a_cancelled, :org_a, 'A cancelled', interval '3 days'),
    (:a_past, :org_a, 'A past', interval '-3 days'),
    (:a_now, :org_a, 'A in progress', interval '-1 hour'),
    (:b_pub, :org_b, 'B published', interval '2 days')
) as event (id, organization_id, title, starts_in);

insert into public.event_hosts (event_id, user_id) values
  (:a_draft, :hal), (:a_pub, :hal), (:a_cancelled, :hal), (:a_past, :hal), (:a_now, :hal),
  (:b_pub, :bob);
update public.events set status = 'published' where id in (:a_pub, :a_past, :a_now, :b_pub);
update public.events set status = 'cancelled' where id = :a_cancelled;

create function tests.rsvp(event uuid, person uuid)
returns text
language sql
as $$
  select format(
    'insert into public.rsvps (event_id, user_id) values (%L, %L) returning user_id', event, person
  );
$$;
create function tests.un_rsvp(event uuid, person uuid)
returns text
language sql
as $$
  select format(
    'delete from public.rsvps where event_id = %L and user_id = %L returning user_id', event, person
  );
$$;
create function tests.going_count(event uuid)
returns integer
language sql
as $$
  select going_count from public.events where id = event;
$$;

-- User: marking and unmarking -----------------------------------------------------------------------

select tests.act_as(:uma);

select results_eq(tests.rsvp(:a_pub, :uma), array[:uma::uuid], 'user can mark going');
select is(tests.going_count(:a_pub), 1, 'the count becomes 1');
select throws_ok(
  tests.rsvp(:a_pub, :uma), '23505', null, 'user cannot mark going twice on one event'
);
select is(tests.going_count(:a_pub), 1, 'the count stays 1 after a duplicate');
select is_empty(
  format(
    'insert into public.rsvps (event_id, user_id) values (%L, %L)
     on conflict do nothing returning user_id',
    :a_pub, :uma
  ),
  'a repeated RSVP that ignores duplicates adds nothing'
);
select is(tests.going_count(:a_pub), 1, 'the count stays 1 after an ignored duplicate');
select results_eq(tests.un_rsvp(:a_pub, :uma), array[:uma::uuid], 'user can unmark going');
select is(tests.going_count(:a_pub), 0, 'the count returns to 0');
select is_empty(tests.un_rsvp(:a_pub, :uma), 'unmarking again does nothing');
select is(tests.going_count(:a_pub), 0, 'the count stays 0');

select isnt_empty(
  tests.rsvp(:a_now, :uma), 'user can mark going on an event that has started but not ended'
);
select throws_ok(
  tests.rsvp(event, :uma), '42501', null, 'user cannot mark going on ' || what
)
from (
  values (:a_draft::uuid, 'a draft'), (:a_cancelled, 'a cancelled event'),
    (:a_past, 'an event that has ended'), (gen_random_uuid(), 'an event that does not exist')
) as closed (event, what);
select throws_ok(
  tests.rsvp(:a_pub, :uli), '42501', null, 'user cannot mark going for someone else'
);
select throws_ok(
  format(
    'insert into public.rsvps (event_id, user_id, created_at) values (%L, %L, %L)',
    :a_pub, :uma, '2000-01-01'
  ),
  '42501', null, 'user cannot choose when they answered'
);
select throws_ok(
  format('update public.rsvps set event_id = %L', :a_pub),
  '42501', null, 'user cannot edit an RSVP'
);
select throws_ok(
  format('update public.events set going_count = 99 where id = %L', :a_pub),
  '42501', null, 'user cannot write the count directly'
);

-- Everyone else who is signed in answers for themselves too ------------------------------------------

select tests.act_as_owner();

create function tests.check_own_rsvp(who text, person uuid, event uuid, other uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);

  return next isnt_empty(tests.rsvp(event, person), who || ' can mark going');
  return next throws_ok(
    tests.rsvp(event, other), '42501', null, who || ' cannot mark going for someone else'
  );
  return next isnt_empty(
    format('select * from public.rsvps where event_id = %L and user_id = %L', event, person),
    who || ' reads their own RSVP'
  );
  return next isnt_empty(tests.un_rsvp(event, person), who || ' can unmark going');

  perform tests.act_as_owner();
end;
$$;

select * from tests.check_own_rsvp('member of A', :ana, :a_pub, :uli);
select * from tests.check_own_rsvp('host', :hal, :a_pub, :uli);
select * from tests.check_own_rsvp('member of B', :bob, :a_pub, :uli);
select * from tests.check_own_rsvp('admin', :root, :a_pub, :uli);
select is(tests.going_count(:a_pub), 0, 'the count is 0 after everyone unmarked');

select tests.act_as(:hal);
select throws_ok(
  tests.rsvp(:a_draft, :hal), '42501', null, 'not even a host can mark going on their own draft'
);

-- Who reads the rows ------------------------------------------------------------------------------

select tests.act_as_owner();

-- Uli answered before Uma.
insert into public.rsvps (event_id, user_id, created_at) values
  (:a_pub, :uma, now() - interval '1 hour'),
  (:a_pub, :uli, now() - interval '2 hours'),
  (:b_pub, :uli, now());
select is(tests.going_count(:a_pub), 2, 'two people going are counted as 2');

select tests.act_as(:uma);

select results_eq(
  'select event_id from public.rsvps order by event_id',
  format('values (%L::uuid), (%L::uuid)', :a_pub, :a_now),
  'user reads only their own RSVPs'
);
select is_empty(
  format('select * from public.rsvps where user_id = %L', :uli),
  'user cannot read the RSVPs of someone else'
);
select is_empty(tests.un_rsvp(:a_pub, :uli), 'user cannot unmark someone else');

select tests.act_as(:ana);
select is_empty('select * from public.rsvps', 'member of A cannot read the rows of others');
select tests.act_as(:hal);
select is_empty('select * from public.rsvps', 'host cannot read the rows of others');
select is_empty(tests.un_rsvp(:a_pub, :uli), 'host cannot unmark someone else');

select tests.act_as(:root);
select is(
  (select count(*) from public.rsvps where user_id in (:uma, :uli)),
  4::bigint, 'admin reads the RSVPs of everyone'
);
select is_empty(tests.un_rsvp(:a_pub, :uli), 'not even an admin can unmark someone else');

-- Visitor ---------------------------------------------------------------------------------------

select tests.act_as_visitor();

select results_eq(
  format('select going_count from public.events where id = %L', :a_pub),
  array[2], 'visitor reads the count'
);
select throws_ok('select * from public.rsvps', '42501', null, 'visitor cannot read RSVPs');
select throws_ok(
  format('insert into public.rsvps (event_id, user_id) values (%L, %L)', :a_pub, :uma),
  '42501', null, 'visitor cannot mark going'
);
select throws_ok('delete from public.rsvps', '42501', null, 'visitor cannot unmark anyone');
select throws_ok(
  format('select * from public.event_attendees(%L)', :a_pub),
  '42501', null, 'visitor cannot call event_attendees()'
);

-- Attendee list -----------------------------------------------------------------------------------

select tests.act_as_owner();

create function tests.check_attendees(who text, person uuid, event uuid, expected text[])
returns text
language plpgsql
as $$
declare
  result text;
begin
  perform tests.act_as(person);
  result := is(
    (select coalesce(array_agg(attendee.display_name), '{}')
     from public.event_attendees(event) as attendee),
    expected, who
  );
  perform tests.act_as_owner();
  return result;
end;
$$;

select tests.check_attendees(
  who || ' reads the attendees of an event of A, first answer first',
  person, :a_pub, array['Uli User', 'Uma User']
)
from (
  values ('member of A', :ana::uuid), ('host', :hal), ('admin', :root)
) as manager (who, person);
select tests.check_attendees(
  who || ' gets no attendees for an event of A', person, :a_pub, '{}'
)
from (
  values ('user who is going', :uma::uuid), ('member of B', :bob)
) as outsider (who, person);
select tests.check_attendees(
  'member of A gets no attendees for an event of B', :ana, :b_pub, '{}'
);
select tests.check_attendees(
  'admin gets no attendees for an event that does not exist', :root, gen_random_uuid(), '{}'
);

select tests.act_as(:ana);
select results_eq(
  format('select * from public.event_attendees(%L)', :a_pub),
  format(
    'values (%L::uuid, %L::text, now() - interval %L, false),
       (%L::uuid, %L::text, now() - interval %L, false)',
    :uli, 'Uli User', '2 hours', :uma, 'Uma User', '1 hour'
  ),
  'an attendee is an id, a name, the time of the answer and whether they attended'
);

-- The count and updated_at ------------------------------------------------------------------------

select tests.act_as_owner();

alter table public.events disable trigger events_set_updated_at;
update public.events set updated_at = '2000-01-01' where id = :a_pub;
alter table public.events enable trigger events_set_updated_at;

select tests.act_as(:ana);
select isnt_empty(tests.rsvp(:a_pub, :ana), 'member of A marks going');
select results_eq(
  format('select going_count, updated_at from public.events where id = %L', :a_pub),
  $$ values (3, '2000-01-01'::timestamptz) $$,
  'an RSVP changes the count and not updated_at'
);
select results_eq(
  format(
    'update public.events set title = %L where id = %L returning updated_at = now()',
    'A published, edited', :a_pub
  ),
  array[true], 'an edit still changes updated_at'
);

-- When events are cancelled, and when people and events go -------------------------------------------

select tests.act_as_owner();
update public.events set status = 'cancelled' where id = :a_pub;

select is(tests.going_count(:a_pub), 3, 'cancelling an event keeps its RSVPs');
select tests.act_as(:ana);
select isnt_empty(tests.un_rsvp(:a_pub, :ana), 'a person can still unmark a cancelled event');

select tests.act_as_owner();
delete from auth.users where id = :uli;

select is(tests.going_count(:a_pub), 1, 'deleting an account lowers the count of one event');
select is(tests.going_count(:b_pub), 0, 'deleting an account lowers the count of the others too');
select is(tests.going_count(:a_now), 1, 'events the person was not going to keep their count');

select tests.act_as(:root);
select isnt_empty(
  format('delete from public.events where id = %L returning id', :a_pub),
  'admin can delete an event that has RSVPs'
);
select isnt_empty(
  format('delete from public.organizations where id = %L returning id', :org_a),
  'admin can delete an organization whose events have RSVPs'
);

select tests.act_as_owner();
select is_empty(
  format('select * from public.rsvps where event_id in (%L, %L)', :a_pub, :a_now),
  'the RSVPs go with their events'
);
select is_empty(
  $$
    select event.id
    from public.events as event
    where event.going_count <> (
      select count(*) from public.rsvps as rsvp where rsvp.event_id = event.id
    )
  $$,
  'every count equals the number of rows'
);

select * from finish();

rollback;
