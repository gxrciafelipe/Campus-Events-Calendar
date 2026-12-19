-- Attendance requests: a person asks the hosts to confirm they were there, during the window; any
-- one host or the admin accepts (which verifies them) or declines. Only they and the requester
-- read the request.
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
\set wes '''00000000-0000-0000-0000-0000000000a8'''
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
\set a_draft '''00000000-0000-0000-0000-0000000000e8'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select col_is_pk(
  'public', 'attendance_requests', array['event_id', 'user_id'],
  'one request per person per event'
);
select ok(
  (select relrowsecurity from pg_catalog.pg_class
   where oid = 'public.attendance_requests'::regclass),
  'RLS is on'
);
select table_privs_are(
  'public', 'attendance_requests', 'anon', '{}'::text[], 'anon has no table privileges'
);
select table_privs_are(
  'public', 'attendance_requests', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole table'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.attendance_requests'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array['authenticated event_id INSERT'],
  'clients name only the event, and edit nothing'
);

select is_definer('public', fn, args, fn || '() is security definer')
from (
  values
    ('decide_attendance_request', array['uuid', 'uuid', 'text']),
    ('accept_attendance_request', array['uuid', 'uuid']),
    ('decline_attendance_request', array['uuid', 'uuid']),
    ('event_attendance_requests', array['uuid'])
) as helper (fn, args);
select is(
  (select proconfig from pg_catalog.pg_proc where oid = fn::regprocedure),
  array['search_path=""'],
  fn || ' has a fixed, empty search_path'
)
from (
  values
    ('public.decide_attendance_request(uuid, uuid, text)'),
    ('public.accept_attendance_request(uuid, uuid)'),
    ('public.decline_attendance_request(uuid, uuid)'),
    ('public.event_attendance_requests(uuid)')
) as helper (fn);
select function_privs_are(
  'public', fn, args, role, '{}'::text[], role || ' cannot call ' || fn || '()'
)
from (
  values
    ('accept_attendance_request', array['uuid', 'uuid']),
    ('decline_attendance_request', array['uuid', 'uuid']),
    ('event_attendance_requests', array['uuid'])
) as helper (fn, args)
cross join (values ('anon')) as caller (role);
select function_privs_are(
  'public', 'decide_attendance_request', array['uuid', 'uuid', 'text'], role, '{}'::text[],
  role || ' cannot call decide_attendance_request() directly'
)
from (values ('anon'), ('authenticated')) as caller (role);

-- People, organizations and events ---------------------------------------------------------------
-- Ana, Hal and Cal are in A; Hal and Cal host its events, Ana hosts none. Bob is in B and hosts
-- its event. Uma, Uli and Wes are in none. Uma is going to A's event in progress; Uli and Wes are
-- walk-ins who never marked going.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:uli, 'uli@example.test', '{"name": "Uli Walkin"}');
select tests.create_user(:wes, 'wes@example.test', '{"name": "Wes Walkin"}');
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
      now() - interval '1 hour', now() + interval '1 hour'),
    (:a_draft, :org_a, 'A draft',
      now() - interval '1 hour', now() + interval '1 hour')
) as event (id, organization_id, title, starts_at, ends_at);

insert into public.event_hosts (event_id, user_id) values
  (:a_now, :hal), (:a_now, :cal), (:a_opens, :hal), (:a_not_yet, :hal), (:a_closes, :hal),
  (:a_closed, :hal), (:b_now, :bob), (:a_cancelled, :hal), (:a_draft, :hal);
update public.events set status = 'published' where id <> :a_draft;
update public.events set status = 'cancelled' where id = :a_cancelled;

insert into public.rsvps (event_id, user_id) values (:a_now, :uma);

create function tests.request(event uuid)
returns text
language sql
as $$
  select format(
    'insert into public.attendance_requests (event_id) values (%L) returning user_id', event
  );
$$;
create function tests.accept(event uuid, person uuid)
returns text
language sql
as $$
  select format('select public.accept_attendance_request(%L, %L)', event, person);
$$;
create function tests.decline(event uuid, person uuid)
returns text
language sql
as $$
  select format('select public.decline_attendance_request(%L, %L)', event, person);
$$;
-- Both read as the owner, to check what was really stored.
create function tests.status_of(event uuid, person uuid)
returns text
language sql
as $$
  select status from public.attendance_requests where event_id = event and user_id = person;
$$;
create function tests.is_verified(event uuid, person uuid)
returns boolean
language sql
as $$
  select exists (
    select 1 from public.attendance_verifications where event_id = event and user_id = person
  );
$$;

-- Requesting ------------------------------------------------------------------------------------

select tests.act_as(:uli);
select results_eq(
  tests.request(:a_now), array[:uli::uuid],
  'a walk-in who never marked going can request attendance'
);
select tests.act_as_owner();
select results_eq(
  format(
    'select status, created_at = now(), decided_by, decided_at from public.attendance_requests
     where event_id = %L and user_id = %L',
    :a_now, :uli
  ),
  $$ values ('pending'::text, true, null::uuid, null::timestamptz) $$,
  'the database fills in the requester, a pending status and the time'
);

select tests.act_as(:uli);
select throws_ok(tests.request(:a_now), '23505', null, 'a second request for the same event fails');
select throws_ok(
  format(
    'insert into public.attendance_requests (event_id, user_id) values (%L, %L)', :a_opens, :uma
  ),
  '42501', null, 'user cannot request attendance for someone else'
);
select throws_ok(
  format(
    'insert into public.attendance_requests (event_id, status) values (%L, %L)',
    :a_opens, 'accepted'
  ),
  '42501', null, 'user cannot send a request that is already accepted'
);
select throws_ok(
  format('update public.attendance_requests set status = %L where event_id = %L', 'accepted', :a_now),
  '42501', null, 'user cannot accept their own request by editing it'
);

-- The edges of the window, and the events that take no requests.
select isnt_empty(tests.request(:a_opens), 'user can request from 30 minutes before the start');
select throws_ok(
  tests.request(:a_not_yet), '42501', null,
  'user cannot request earlier than 30 minutes before the start'
);
select isnt_empty(tests.request(:a_closes), 'user can request until 7 days after the end');
select throws_ok(
  tests.request(:a_closed), '42501', null, 'user cannot request later than 7 days after the end'
);
select throws_ok(
  tests.request(:a_cancelled), '42501', null, 'user cannot request at a cancelled event'
);
select throws_ok(tests.request(:a_draft), '42501', null, 'user cannot request at a draft event');
select throws_ok(
  tests.request(gen_random_uuid()), '42501', null,
  'user cannot request at an event that does not exist'
);

select tests.act_as(:root);
select throws_ok(
  tests.request(:a_draft), '42501', null, 'admin, who sees drafts, cannot request at one either'
);

select tests.act_as(:hal);
select throws_ok(
  tests.request(:a_now), '42501', null, 'host cannot request attendance at their own event'
);
select isnt_empty(
  tests.request(:b_now), 'host can request attendance at an event they do not host'
);

select tests.act_as_visitor();
select throws_ok(tests.request(:a_now), '42501', null, 'visitor cannot request attendance');
select throws_ok(
  'select * from public.attendance_requests', '42501', null, 'visitor cannot read requests'
);

-- Ana, who is in A but does not host, and Uma, who is going, request too.
select tests.act_as(:ana);
select isnt_empty(tests.request(:a_now), 'member of A who does not host can request attendance');
select tests.act_as(:uma);
select isnt_empty(tests.request(:a_now), 'a person going can request attendance');

-- Who reads the requests -------------------------------------------------------------------------
-- At A in progress: Uli, Ana and Uma. Uli also at A opening now and A closing now; Hal at B.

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
    (select count(*) from public.attendance_requests), expected, who || ' reads ' || what
  );
  perform tests.act_as_owner();
  return result;
end;
$$;

select tests.check_reads('requester', :uli, 3, 'their own requests');
select tests.check_reads('another requester', :uma, 1, 'only their own request');
select tests.check_reads(
  'member of A who does not host', :ana, 1, 'only their own request, not the event''s'
);
select tests.check_reads(
  'host', :hal, 6, 'the requests of the events they host, and their own'
);
select tests.check_reads('co-host', :cal, 3, 'the requests of the event they co-host');
select tests.check_reads('member of B', :bob, 1, 'only the request at the event of B they host');
select tests.check_reads('admin', :root, 6, 'every request');
select tests.check_reads('a user with no requests', :wes, 0, 'nothing');

select tests.act_as(:hal);
select results_eq(
  format(
    'select display_name, status from public.event_attendance_requests(%L) order by display_name',
    :a_now
  ),
  $$ values ('Ana Member'::text, 'pending'::text), ('Uli Walkin', 'pending'), ('Uma User', 'pending') $$,
  'a host reads the event''s requests with the requesters'' names'
);
select tests.act_as(:root);
select isnt_empty(
  format('select * from public.event_attendance_requests(%L)', :a_now),
  'admin reads the event''s requests with names'
);

select tests.act_as_owner();
create function tests.check_no_names(who text, person uuid)
returns text
language plpgsql
as $$
declare
  result text;
begin
  perform tests.act_as(person);
  result := is(
    (select count(*) from public.event_attendance_requests('00000000-0000-0000-0000-0000000000e1')),
    0::bigint,
    who || ' gets no names from the request list'
  );
  perform tests.act_as_owner();
  return result;
end;
$$;

select tests.check_no_names('member of A who does not host', :ana);
select tests.check_no_names('member of B', :bob);
select tests.check_no_names('requester', :uli);
select tests.check_no_names('user', :wes);

select tests.act_as_visitor();
select throws_ok(
  format('select * from public.event_attendance_requests(%L)', :a_now), '42501', null,
  'visitor cannot call the request list'
);

-- Deciding: who cannot -----------------------------------------------------------------------------

select tests.act_as(:uli);
select throws_ok(
  tests.accept(:a_now, :uli), '42501', null, 'the requester cannot accept their own request'
);
select throws_ok(
  tests.accept(:a_now, :uma), '42501', null, 'a requester cannot accept someone else''s request'
);
select tests.act_as(:ana);
select throws_ok(
  tests.accept(:a_now, :uli), '42501', null, 'member of A who does not host cannot accept'
);
select throws_ok(
  tests.decline(:a_now, :uli), '42501', null, 'member of A who does not host cannot decline'
);
select tests.act_as(:bob);
select throws_ok(tests.accept(:a_now, :uli), '42501', null, 'member of B cannot accept at A');
select throws_ok(tests.decline(:a_now, :uli), '42501', null, 'member of B cannot decline at A');
select tests.act_as(:wes);
select throws_ok(tests.accept(:a_now, :uli), '42501', null, 'user cannot accept');
select throws_ok(tests.decline(:a_now, :uli), '42501', null, 'user cannot decline');
select throws_ok(
  tests.accept(gen_random_uuid(), :uli), '42501', null,
  'someone who cannot decide learns nothing about an event that does not exist'
);
select tests.act_as_visitor();
select throws_ok(tests.accept(:a_now, :uli), '42501', null, 'visitor cannot accept');
select throws_ok(tests.decline(:a_now, :uli), '42501', null, 'visitor cannot decline');

select tests.act_as_owner();
select is(tests.status_of(:a_now, :uli), 'pending', 'after all that, the request is still pending');
select ok(not tests.is_verified(:a_now, :uli), 'and nobody verified the walk-in');

-- Deciding: accept -------------------------------------------------------------------------------

select tests.act_as(:hal);
select results_eq(
  tests.accept(:a_now, :uli), array['accepted'::text], 'host accepts a walk-in''s request'
);
select tests.act_as_owner();
select results_eq(
  format(
    'select status, decided_by, decided_at = now() from public.attendance_requests
     where event_id = %L and user_id = %L',
    :a_now, :uli
  ),
  format('values (%L::text, %L::uuid, true)', 'accepted', :hal),
  'the request says who accepted it and when'
);
select results_eq(
  format(
    'select verified_by from public.attendance_verifications where event_id = %L and user_id = %L',
    :a_now, :uli
  ),
  array[:hal::uuid],
  'accepting verified the walk-in, by the host who accepted'
);
select results_eq(
  format(
    'select badge.slug from public.user_badges as held
     join public.badges as badge on badge.id = held.badge_id
     where held.user_id = %L',
    :uli
  ),
  array['attended-1'::text],
  'the accepted request earned the walk-in their first badge'
);

select tests.act_as(:cal);
select results_eq(
  tests.accept(:a_now, :uli), array['accepted'::text],
  'a second host accepting the same request changes nothing'
);
select results_eq(
  tests.decline(:a_now, :uli), array['accepted'::text],
  'a second host declining an accepted request changes nothing'
);
select tests.act_as_owner();
select is(
  (select decided_by from public.attendance_requests where event_id = :a_now and user_id = :uli),
  :hal::uuid,
  'the first decision stands'
);
select ok(tests.is_verified(:a_now, :uli), 'and the walk-in is still verified');

select tests.act_as(:uli);
select is_empty(
  format(
    'delete from public.attendance_requests where event_id = %L returning user_id', :a_now
  ),
  'the requester cannot withdraw an accepted request'
);

-- Already verified: Uma is going and a host marks her, then her request is accepted.
select tests.act_as(:cal);
select isnt_empty(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)
     returning user_id',
    :a_now, :uma
  ),
  'direct marking from the going list is unchanged'
);
select tests.act_as(:hal);
select results_eq(
  tests.accept(:a_now, :uma), array['accepted'::text],
  'accepting someone already verified simply accepts the request'
);
select tests.act_as_owner();
select is(
  (select verified_by from public.attendance_verifications
   where event_id = :a_now and user_id = :uma),
  :cal::uuid,
  'the earlier verification is kept as it was'
);

-- Deciding: decline ------------------------------------------------------------------------------

select tests.act_as(:cal);
select results_eq(
  tests.decline(:a_now, :ana), array['declined'::text], 'co-host declines a request'
);
select tests.act_as(:hal);
select results_eq(
  tests.accept(:a_now, :ana), array['declined'::text],
  'another host accepting a declined request changes nothing'
);
select tests.act_as_owner();
select ok(not tests.is_verified(:a_now, :ana), 'the declined person was not verified');

select tests.act_as(:ana);
select throws_ok(
  tests.request(:a_now), '23505', null, 'after a decline, the person cannot request again'
);
select is_empty(
  format(
    'delete from public.attendance_requests where event_id = %L returning user_id', :a_now
  ),
  'the person cannot withdraw a declined request to send another'
);

-- A host can still mark them from the going list, once they are going.
select tests.act_as(:hal);
select throws_ok(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)',
    :a_now, :ana
  ),
  '42501', null, 'a declined request does not let a host mark someone who is not going'
);
select tests.act_as(:ana);
insert into public.rsvps (event_id, user_id) values ('00000000-0000-0000-0000-0000000000e1', auth.uid());
select tests.act_as(:hal);
select isnt_empty(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)
     returning user_id',
    :a_now, :ana
  ),
  'a host can still mark a declined person from the going list'
);

-- Withdrawing ------------------------------------------------------------------------------------

select tests.act_as(:wes);
select isnt_empty(tests.request(:a_now), 'another walk-in requests');
select tests.act_as(:hal);
select is_empty(
  format(
    'delete from public.attendance_requests where event_id = %L and user_id = %L returning user_id',
    :a_now, :wes
  ),
  'a host cannot delete someone''s request'
);
select tests.act_as(:uli);
select is_empty(
  format(
    'delete from public.attendance_requests where event_id = %L and user_id = %L returning user_id',
    :a_now, :wes
  ),
  'a user cannot withdraw someone else''s request'
);
select tests.act_as(:wes);
select results_eq(
  format(
    'delete from public.attendance_requests where event_id = %L returning user_id', :a_now
  ),
  array[:wes::uuid],
  'the requester withdraws their pending request'
);
select isnt_empty(tests.request(:a_now), 'after withdrawing, they can request again');

select tests.act_as(:hal);
select throws_ok(
  tests.accept(:a_now, :root), 'P0002', null,
  'a host accepting a request that does not exist is told so'
);

-- The relaxed rule on verifications ---------------------------------------------------------------

select throws_ok(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)',
    :a_now, :wes
  ),
  '42501', null, 'a pending request does not let a host mark someone who is not going'
);
select results_eq(
  format(
    'delete from public.attendance_verifications where event_id = %L and user_id = %L
     returning user_id',
    :a_now, :uli
  ),
  array[:uli::uuid],
  'a host can undo a verification that came from a request'
);
select isnt_empty(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)
     returning user_id',
    :a_now, :uli
  ),
  'an accepted request lets a host mark that person again, though not going'
);
select tests.act_as(:ana);
select throws_ok(
  format(
    'insert into public.attendance_verifications (event_id, user_id) values (%L, %L)',
    :a_now, :uli
  ),
  '42501', null, 'an accepted request does not let a member who does not host mark anyone'
);

-- The admin ----------------------------------------------------------------------------------------

select tests.act_as(:root);
select isnt_empty(tests.request(:b_now), 'admin can request attendance at an event');
select throws_ok(
  tests.accept(:b_now, :root), '42501', null, 'admin cannot accept their own request'
);
select results_eq(
  tests.accept(:b_now, :hal), array['accepted'::text],
  'admin accepts a request at an event they do not host'
);
select tests.act_as(:bob);
select results_eq(
  tests.decline(:b_now, :root), array['declined'::text],
  'the host declines the admin''s request'
);

-- Outside the window, and cancelled events --------------------------------------------------------
-- These requests were sent while the windows were open; the owner writes them now.

select tests.act_as_owner();
insert into public.attendance_requests (event_id, user_id) values
  (:a_closed, :uma), (:a_not_yet, :uma), (:a_cancelled, :uma), (:a_cancelled, :uli);

select tests.act_as(:hal);
select throws_ok(
  tests.accept(:a_closed, :uma), '23514', null,
  'host cannot accept later than 7 days after the end'
);
select throws_ok(
  tests.decline(:a_closed, :uma), '23514', null,
  'host cannot decline later than 7 days after the end'
);
select throws_ok(
  tests.accept(:a_not_yet, :uma), '23514', null,
  'host cannot accept earlier than 30 minutes before the start'
);
select throws_ok(
  tests.accept(:a_cancelled, :uma), '23514', null, 'host cannot accept at a cancelled event'
);
select results_eq(
  tests.decline(:a_cancelled, :uli), array['declined'::text],
  'host can decline at a cancelled event'
);
select tests.act_as(:root);
select throws_ok(
  tests.accept(:a_closed, :uma), '23514', null, 'admin cannot accept after the window closes'
);
select tests.act_as_owner();
select ok(
  not tests.is_verified(:a_closed, :uma) and not tests.is_verified(:a_cancelled, :uma),
  'nobody was verified outside the window or at a cancelled event'
);
select is(tests.status_of(:a_closed, :uma), 'pending', 'the refused requests stay pending');

-- Rules the owner is held to as well ---------------------------------------------------------------

select throws_ok(
  format(
    'insert into public.attendance_requests (event_id, user_id, status, decided_by, decided_at)
     values (%L, %L, %L, %L, now())',
    :b_now, :uma, 'accepted', :uma
  ),
  '23514', null, 'not even the owner can record someone deciding their own request'
);
select throws_ok(
  format(
    'insert into public.attendance_requests (event_id, user_id, status) values (%L, %L, %L)',
    :b_now, :uma, 'maybe'
  ),
  '23514', null, 'a request is pending, accepted or declined'
);
select throws_ok(
  format(
    'insert into public.attendance_requests (event_id, user_id, status) values (%L, %L, %L)',
    :b_now, :uma, 'accepted'
  ),
  '23514', null, 'a decided request says when it was decided'
);

-- When people and events go -----------------------------------------------------------------------

-- Cal co-hosts A's event in progress with Hal, so the account can go.
delete from auth.users where id = :cal;
select results_eq(
  format(
    'select status, decided_by from public.attendance_requests
     where event_id = %L and user_id = %L',
    :a_now, :ana
  ),
  $$ values ('declined'::text, null::uuid) $$,
  'a request decided by a deleted account stays decided, without a decider'
);
delete from auth.users where id = :uli;
select is_empty(
  format('select * from public.attendance_requests where user_id = %L', :uli),
  'the requests of a deleted account go with it'
);
delete from public.events where id = :a_now;
select is_empty(
  format('select * from public.attendance_requests where event_id = %L', :a_now),
  'the requests go with their event'
);

select * from finish();

rollback;
