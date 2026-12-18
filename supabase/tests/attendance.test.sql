-- Attendance verifications: a host or the admin marks a person going as attended, inside the
-- window; any host undoes it; the person and the event's managers read it.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set ana '''00000000-0000-0000-0000-0000000000a2'''
\set bob '''00000000-0000-0000-0000-0000000000a3'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set hal '''00000000-0000-0000-0000-0000000000a5'''
\set cal '''00000000-0000-0000-0000-0000000000a6'''
\set uli '''00000000-0000-0000-0000-0000000000a7'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set org_b '''00000000-0000-0000-0000-0000000000f2'''
\set cat '''00000000-0000-0000-0000-0000000000c1'''
\set a_now '''00000000-0000-0000-0000-0000000000e1'''
\set a_opens '''00000000-0000-0000-0000-0000000000e2'''
\set a_not_yet '''00000000-0000-0000-0000-0000000000e3'''
\set a_closes '''00000000-0000-0000-0000-0000000000e4'''
\set a_closed '''00000000-0000-0000-0000-0000000000e5'''
\set b_now '''00000000-0000-0000-0000-0000000000e6'''
\set a_cancelled '''00000000-0000-0000-0000-0000000000e7'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select col_is_pk(
  'public', 'attendance_verifications', array['event_id', 'user_id'],
  'one row per person per event'
);
select ok(
  (select relrowsecurity from pg_catalog.pg_class
   where oid = 'public.attendance_verifications'::regclass),
  'RLS is on'
);
select table_privs_are(
  'public', 'attendance_verifications', 'anon', '{}'::text[], 'anon has no table privileges'
);
select table_privs_are(
  'public', 'attendance_verifications', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole table'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.attendance_verifications'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array['authenticated event_id INSERT', 'authenticated user_id INSERT'],
  'clients name only the event and the person, and edit nothing'
);

select isnt_definer(
  'public', 'attendance_window', array['uuid'],
  'attendance_window() runs with the caller''s rights'
);
select is_definer('public', 'is_going', array['uuid', 'uuid'], 'is_going() is security definer');
select volatility_is(
  'public', fn, args, 'stable', fn || '() is stable'
)
from (
  values ('attendance_window', array['uuid']), ('is_going', array['uuid', 'uuid'])
) as helper (fn, args);
select is(
  (select proconfig from pg_catalog.pg_proc where oid = fn::regprocedure),
  array['search_path=""'],
  fn || ' has a fixed, empty search_path'
)
from (
  values
    ('public.attendance_window(uuid)'), ('public.is_going(uuid, uuid)'),
    ('public.event_attendees(uuid)')
) as helper (fn);
select function_privs_are(
  'public', fn, args, 'anon', '{}'::text[], 'anon cannot call ' || fn || '()'
)
from (
  values
    ('attendance_window', array['uuid']), ('is_going', array['uuid', 'uuid']),
    ('event_attendees', array['uuid'])
) as helper (fn, args);

-- People, organizations and events ---------------------------------------------------------------
-- Ana, Hal and Cal are in A; Hal and Cal host its events, Ana hosts none. Bob is in B and hosts
-- its event. Uma and Uli are in none.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:uli, 'uli@example.test', '{"name": "Uli User"}');
select tests.create_user(:ana, 'ana@example.test', '{"name": "Ana Member"}');
select tests.create_user(:hal, 'hal@example.test', '{"name": "Hal Host"}');
select tests.create_user(:cal, 'cal@example.test', '{"name": "Cal Cohost"}');
select tests.create_user(:bob, 'bob@example.test', '{"name": "Bob Member"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key) values
  (:org_a, 'Test Org A', 'A event', 'teal'),
  (:org_b, 'Test Org B', 'B event', 'slate');
insert into public.memberships (organization_id, user_id)
values (:org_a, :ana), (:org_a, :hal), (:org_a, :cal), (:org_b, :bob);
insert into public.categories (id, slug, name) values (:cat, 'test-category', 'Test category');

-- The time stands still inside the transaction, so the edges of the window are exact.
insert into public.events (id, organization_id, title, category_id, location, starts_at, ends_at)
select event.id, event.organization_id, event.title, :cat, 'Test room', event.starts_at,
  event.ends_at
from (
  values
    (:a_now::uuid, :org_a::uuid, 'A in progress',
      now() - interval '1 hour', now() + interval '1 hour'),
    (:a_opens, :org_a, 'A opening now',
      now() + interval '30 minutes', now() + interval '2 hours'),
    (:a_not_yet, :org_a, 'A not yet open',
      now() + interval '30 minutes 1 second', now() + interval '2 hours'),
    (:a_closes, :org_a, 'A closing now',
      now() - interval '7 days 2 hours', now() - interval '7 days'),
    (:a_closed, :org_a, 'A closed',
      now() - interval '7 days 2 hours', now() - interval '7 days 1 second'),
    (:b_now, :org_b, 'B in progress',
      now() - interval '1 hour', now() + interval '1 hour'),
    (:a_cancelled, :org_a, 'A cancelled',
      now() - interval '1 hour', now() + interval '1 hour')
) as event (id, organization_id, title, starts_at, ends_at);

insert into public.event_hosts (event_id, user_id) values
  (:a_now, :hal), (:a_now, :cal), (:a_opens, :hal), (:a_not_yet, :hal), (:a_closes, :hal),
  (:a_closed, :hal), (:b_now, :bob), (:a_cancelled, :hal);
update public.events set status = 'published';

-- Uma is going to everything. At A's event in progress, so are Uli, Ana, Hal and the admin; Bob
-- and Cal are not. Some of these events have ended, so the rows are written by the owner.
insert into public.rsvps (event_id, user_id)
select event_id, :uma
from unnest(
  array[:a_now, :a_opens, :a_not_yet, :a_closes, :a_closed, :b_now, :a_cancelled]::uuid[]
) as event_id;

-- The cancelled event was published while Uma and Uli marked going, and Uma was marked as
-- attended before it was cancelled.
insert into public.rsvps (event_id, user_id) values (:a_cancelled, :uli);
insert into public.attendance_verifications (event_id, user_id, verified_by)
values (:a_cancelled, :uma, :hal);
update public.events set status = 'cancelled' where id = :a_cancelled;
insert into public.rsvps (event_id, user_id)
select :a_now, person
from unnest(array[:uli, :ana, :hal, :root]::uuid[]) as person;

create function tests.verify(event uuid, person uuid)
returns text
language sql
as $$
  select format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)
     returning user_id',
    event, person
  );
$$;
create function tests.undo(event uuid, person uuid)
returns text
language sql
as $$
  select format(
    'delete from public.attendance_verifications where event_id = %L and user_id = %L
     returning user_id',
    event, person
  );
$$;

-- The window --------------------------------------------------------------------------------------

select tests.act_as(:hal);
select is(
  public.attendance_window(:a_now),
  tstzrange(now() - interval '1 hour 30 minutes', now() + interval '7 days 1 hour', '[]'),
  'the window runs from 30 minutes before the start to 7 days after the end'
);
select tests.act_as(:uma);
select is(
  public.attendance_window(gen_random_uuid()), null,
  'there is no window for an event that does not exist'
);

-- Host: marking -----------------------------------------------------------------------------------

select tests.act_as(:hal);

select results_eq(
  tests.verify(:a_now, :uma), array[:uma::uuid], 'host can mark a person going as attended'
);
select tests.act_as_owner();
select results_eq(
  format(
    'select verified_by, verified_at = now() from public.attendance_verifications
     where event_id = %L and user_id = %L',
    :a_now, :uma
  ),
  format('values (%L::uuid, true)', :hal),
  'the database fills in who verified and when'
);

select tests.act_as(:cal);
select is_empty(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)
     on conflict do nothing returning user_id',
    :a_now, :uma
  ),
  'a second host marking the same person, ignoring duplicates, adds nothing'
);
select throws_ok(
  tests.verify(:a_now, :uma), '23505', null,
  'a second host marking the same person plainly is refused as a duplicate'
);
select tests.act_as_owner();
select is(
  (select verified_by from public.attendance_verifications
   where event_id = :a_now and user_id = :uma),
  :hal::uuid,
  'after the second host''s attempts the first verification is unchanged'
);

select tests.act_as(:hal);
select throws_ok(
  tests.verify(:a_now, :hal), '23514', null, 'host cannot mark themselves as attended'
);
select throws_ok(
  tests.verify(:a_now, :bob), '42501', null, 'host cannot mark someone who is not going'
);
select throws_ok(
  tests.verify(:b_now, :uma), '42501', null, 'host cannot mark attendance at another event'
);
select throws_ok(
  tests.verify(gen_random_uuid(), :uma), '42501', null,
  'host cannot mark attendance at an event that does not exist'
);
select throws_ok(
  format(
    'insert into public.attendance_verifications (event_id, user_id, verified_by)
     values (%L, %L, %L)',
    :a_now, :uli, :cal
  ),
  '42501', null, 'host cannot name someone else as the verifier'
);
select throws_ok(
  format(
    'insert into public.attendance_verifications (event_id, user_id, verified_at)
     values (%L, %L, %L)',
    :a_now, :uli, '2000-01-01'
  ),
  '42501', null, 'host cannot choose when the verification was made'
);
select throws_ok(
  format(
    'update public.attendance_verifications set verified_at = now() where event_id = %L',
    :a_now
  ),
  '42501', null, 'host cannot edit a verification'
);

-- The edges of the window.
select isnt_empty(
  tests.verify(:a_opens, :uma), 'host can mark attendance from 30 minutes before the start'
);
select throws_ok(
  tests.verify(:a_not_yet, :uma), '42501', null,
  'host cannot mark attendance earlier than 30 minutes before the start'
);
select isnt_empty(
  tests.verify(:a_closes, :uma), 'host can mark attendance until 7 days after the end'
);
select throws_ok(
  tests.verify(:a_closed, :uma), '42501', null,
  'host cannot mark attendance later than 7 days after the end'
);
select throws_ok(
  tests.verify(:a_cancelled, :uli), '42501', null,
  'host cannot mark attendance at a cancelled event, even inside the window'
);

-- Everyone else -----------------------------------------------------------------------------------

select tests.act_as(:ana);
select throws_ok(
  tests.verify(:a_now, :uli), '42501', null,
  'member of A who does not host the event cannot mark attendance'
);
select tests.act_as(:uli);
select throws_ok(
  tests.verify(:a_now, :ana), '42501', null, 'user cannot mark someone else as attended'
);
select throws_ok(
  tests.verify(:a_now, :uli), '42501', null, 'user cannot mark themselves as attended'
);
select tests.act_as(:uma);
select throws_ok(
  tests.verify(:b_now, :uma), '42501', null,
  'a person going cannot mark themselves as attended'
);
select tests.act_as(:bob);
select throws_ok(
  tests.verify(:a_now, :uli), '42501', null,
  'member of B cannot mark attendance at an event of A'
);
select isnt_empty(
  tests.verify(:b_now, :uma), 'member of B marks attendance at the event of B they host'
);

select tests.act_as(:root);
select isnt_empty(
  tests.verify(:a_now, :uli), 'admin can mark attendance at an event they do not host'
);
select throws_ok(
  tests.verify(:a_now, :root), '23514', null, 'admin cannot mark themselves as attended'
);
select throws_ok(
  tests.verify(:a_now, :bob), '42501', null, 'admin cannot mark someone who is not going'
);
select throws_ok(
  tests.verify(:a_not_yet, :uma), '42501', null,
  'admin cannot mark attendance before the window opens'
);
select throws_ok(
  tests.verify(:a_closed, :uma), '42501', null,
  'admin cannot mark attendance after the window closes'
);
select throws_ok(
  tests.verify(:a_cancelled, :uli), '42501', null,
  'admin cannot mark attendance at a cancelled event'
);

select tests.act_as_visitor();
select throws_ok(
  tests.verify(:a_now, :ana), '42501', null, 'visitor cannot mark attendance'
);
select throws_ok(
  'select * from public.attendance_verifications', '42501', null,
  'visitor cannot read verifications'
);
select throws_ok(
  'delete from public.attendance_verifications', '42501', null, 'visitor cannot undo verifications'
);

-- is_going() tells only event managers -------------------------------------------------------------

select tests.act_as(:hal);
select ok(public.is_going(:a_now, :uli), 'a host learns that a person is going to their event');
select ok(
  not public.is_going(:a_now, :bob), 'a host learns that a person is not going to their event'
);
select tests.act_as(:uma);
select ok(
  not public.is_going(:a_now, :uli),
  'someone who does not manage the event learns nothing about who is going'
);

-- Who reads the rows ------------------------------------------------------------------------------
-- Marked so far: Uma at A in progress (by Hal), A opening now, A closing now, A cancelled (before
-- it was) and B in progress; Uli at A in progress (by the admin).

select tests.act_as_owner();

create function tests.check_reads(who text, person uuid, expected bigint, what text)
returns text
language plpgsql
as $$
declare
  result text;
begin
  perform tests.act_as(person);
  result := is(
    (select count(*) from public.attendance_verifications), expected, who || ' reads ' || what
  );
  perform tests.act_as_owner();
  return result;
end;
$$;

select tests.check_reads('user who attended', :uma, 5, 'their own verifications');
select tests.check_reads('another user who attended', :uli, 1, 'only their own verification');
select tests.check_reads(
  'member of A who does not host', :ana, 5, 'the verifications of the events of A'
);
select tests.check_reads('host', :hal, 5, 'the verifications of the events of A');
select tests.check_reads('member of B', :bob, 1, 'only the verification of the event of B');
select tests.check_reads('admin', :root, 6, 'every verification');

select tests.act_as(:uma);
select is_empty(
  format('select * from public.attendance_verifications where user_id = %L', :uli),
  'user cannot read someone else''s verification'
);

-- The attendee list -------------------------------------------------------------------------------

select tests.act_as(:ana);
select results_eq(
  format(
    'select display_name, verified from public.event_attendees(%L) order by display_name', :a_now
  ),
  $$
    values
      ('Ana Member'::text, false), ('Hal Host', false), ('Root Admin', false),
      ('Uli User', true), ('Uma User', true)
  $$,
  'the attendee list says who has been marked as attended'
);
select tests.act_as(:uma);
select is_empty(
  format('select * from public.event_attendees(%L)', :a_now),
  'someone who does not manage the event still gets no attendees'
);

-- Undo --------------------------------------------------------------------------------------------

select tests.act_as(:ana);
select is_empty(
  tests.undo(:a_now, :uma), 'member of A who does not host cannot undo a verification'
);
select tests.act_as(:bob);
select is_empty(tests.undo(:a_now, :uma), 'member of B cannot undo a verification at A');
select tests.act_as(:uma);
select is_empty(tests.undo(:a_now, :uma), 'a person cannot undo their own verification');
select tests.act_as(:uli);
select is_empty(tests.undo(:a_now, :uma), 'user cannot undo someone else''s verification');

select tests.act_as_owner();
select is(
  (select count(*) from public.attendance_verifications), 6::bigint, 'nothing was undone'
);

select tests.act_as(:cal);
select results_eq(
  tests.undo(:a_now, :uma), array[:uma::uuid],
  'any host can undo a verification another host made'
);
select tests.act_as(:root);
select results_eq(
  tests.undo(:a_now, :uli), array[:uli::uuid], 'admin can undo a verification'
);
select tests.act_as(:hal);
select results_eq(
  tests.undo(:a_closes, :uma), array[:uma::uuid], 'host can undo until 7 days after the end'
);
select results_eq(
  tests.undo(:a_cancelled, :uma), array[:uma::uuid],
  'host can undo a verification made before the event was cancelled'
);
select tests.act_as(:cal);
select isnt_empty(
  tests.verify(:a_now, :uma), 'after an undo, the person can be marked again'
);

-- Rows outside the window, written by the owner, stay as they are.
select tests.act_as_owner();
insert into public.attendance_verifications (event_id, user_id, verified_by)
values (:a_closed, :uma, :hal), (:a_not_yet, :uma, :hal);

select tests.act_as(:hal);
select is_empty(
  tests.undo(:a_closed, :uma), 'host cannot undo later than 7 days after the end'
);
select is_empty(
  tests.undo(:a_not_yet, :uma), 'host cannot undo earlier than 30 minutes before the start'
);
select tests.act_as(:root);
select is_empty(tests.undo(:a_closed, :uma), 'admin cannot undo after the window closes');

-- When people and events go -----------------------------------------------------------------------

select tests.act_as_owner();

select throws_ok(
  format(
    'insert into public.attendance_verifications (event_id, user_id, verified_by)
     values (%L, %L, %L)',
    :b_now, :bob, :bob
  ),
  '23514', null, 'not even the owner can record someone verifying themselves'
);

-- Cal co-hosts A's event in progress with Hal, so the account can go.
delete from auth.users where id = :cal;
select results_eq(
  format(
    'select verified_by from public.attendance_verifications where event_id = %L and user_id = %L',
    :a_now, :uma
  ),
  array[null::uuid],
  'a verification made by a deleted account stays, without a verifier'
);

delete from auth.users where id = :uma;
select is_empty(
  format('select * from public.attendance_verifications where user_id = %L', :uma),
  'the verifications of a deleted account go with it'
);

select tests.act_as(:root);
select isnt_empty(
  format('delete from public.events where id = %L returning id', :b_now),
  'admin can delete an event that has verifications'
);
select tests.act_as_owner();
insert into public.attendance_verifications (event_id, user_id, verified_by)
values (:a_closed, :uli, :hal);
select tests.act_as(:root);
select isnt_empty(
  format('delete from public.events where id = %L returning id', :a_closed),
  'admin can delete an event whose window has closed, verifications and all'
);
select tests.act_as_owner();
select is_empty(
  format(
    'select * from public.attendance_verifications where event_id in (%L, %L)', :b_now, :a_closed
  ),
  'the verifications go with their events'
);

select * from finish();

rollback;
