-- The permission matrix in PLAN.md section 6, row by row, for every column.
-- A task that changes a policy changes the matrix there and the row here.
--
-- Each row is one statement, run as every column in turn and undone after each. The people who
-- may do it prove that the statement works, so "denied" never means "wrong statement". When
-- nobody may, a "by SQL" line proves it instead.
--
-- The columns are the matrix's, with "Org member" split in two: everything here happens in
-- organization A, so a member of B has the rights of a plain user.
begin;

\set with_fixtures 1
\ir fixtures.sql

select no_plan();
select tests.create_cast();

-- Files are not part of the shared cast: only row 12 needs one.
insert into storage.objects (bucket_id, name)
values ('flyers', tests.id('organization A') || '/' || tests.id('published event') || '/old.webp');

-- How a row is checked ---------------------------------------------------------------------------

create function tests.columns()
returns text[]
language sql
immutable
as $$
  select array['visitor', 'user', 'member of B', 'member of A', 'host', 'admin'];
$$;

-- What was printed, because the test runner hides the names of tests that pass.
create table tests.report (id integer generated always as identity, line text not null);

create function tests.record(line text)
returns text
language sql
as $$
  insert into tests.report (line) values (split_part(line, E'\n', 1));
  select line;
$$;

-- Runs a statement as someone and undoes it. Returns '<n> rows' or 'error <code>: <message>'.
create function tests.outcome(who text, statement text)
returns text
language plpgsql
as $$
declare
  affected bigint;
begin
  perform tests.act_as_cast(who);
  execute statement;
  get diagnostics affected = row_count;
  -- Leaving through an error rolls back the statement and the change of role.
  raise exception using errcode = 'TS001', message = affected || ' rows';
exception
  when sqlstate 'TS001' then
    return sqlerrm;
  when others then
    return format('error %s: %s', sqlstate, sqlerrm);
end;
$$;

create function tests.describe(number text, who text, is_allowed boolean, action text)
returns text
language sql
as $$
  select concat_ws(' ', number, who, case when is_allowed then 'can' else 'cannot' end, action);
$$;

-- One test per column. Allowed means exactly `rows` rows. Denied means no rows or one of the
-- `refusals`; 42501 is what both a missing grant and a policy raise.
create function tests.matrix_row(
  number text,
  action text,
  statement text,
  allowed text[],
  rows bigint default 1,
  refusals text[] default array['42501']
)
returns setof text
language plpgsql
as $$
declare
  who text;
  result text;
  passed boolean;
begin
  if not allowed <@ tests.columns() then
    raise exception '% names an unknown column: %', number, allowed;
  end if;

  foreach who in array tests.columns() loop
    result := tests.outcome(who, statement);
    if who = any (allowed) then
      passed := result = rows || ' rows';
    else
      passed := result = '0 rows' or substring(result from '^error (.{5}):') = any (refusals);
    end if;

    return next tests.record(ok(
      coalesce(passed, false),
      tests.describe(number, who, who = any (allowed), action)
    ));
    if passed is not true then
      return next diag('Result: ' || result);
    end if;
  end loop;
end;
$$;

-- The database owner, outside the API, is not held by RLS or grants.
create function tests.by_sql(number text, action text, statement text)
returns text
language sql
as $$
  select tests.record(
    is(tests.outcome('owner', statement), '1 rows', format('%s by SQL: can %s', number, action))
  );
$$;

-- Cells that need a table a later task creates. They fail, as todo tests may. That task replaces
-- the call with matrix_row().
create function tests.todo_row(number text, action text, allowed text[], task text)
returns setof text
language plpgsql
as $$
declare
  who text;
begin
  if not allowed <@ tests.columns() then
    raise exception '% names an unknown column: %', number, allowed;
  end if;

  foreach who in array tests.columns() loop
    perform todo(task, 1);
    -- Only the result line: the rest is a notice that the test failed.
    return next tests.record(split_part(
      fail(tests.describe(number, who, who = any (allowed), action)), E'\n', 1
    ));
  end loop;
end;
$$;

-- Groups of columns that many rows share.
\set nobody 'array[]::text[]'
\set everyone 'tests.columns()'
\set signed_in 'array[''user'', ''member of B'', ''member of A'', ''host'', ''admin'']'
\set managers 'array[''member of A'', ''host'', ''admin'']'
\set hosts 'array[''host'', ''admin'']'
\set admin 'array[''admin'']'

-- 1 to 3: looking around and signing up ----------------------------------------------------------

select tests.matrix_row('M01', 'view A''s published event, its host, label and going count', $$
  select 1
  from public.events as event
  join public.organizations as organization on organization.id = event.organization_id
  join public.event_hosts as host on host.event_id = event.id
  where event.id = tests.id('published event')
    and organization.label = 'A event'
    and host.display_name = 'Hal Host'
    and event.going_count = 6
$$, :everyone);
select tests.matrix_row('M01', 'view A''s cancelled event, its host, label and going count', $$
  select 1
  from public.events as event
  join public.organizations as organization on organization.id = event.organization_id
  join public.event_hosts as host on host.event_id = event.id
  where event.id = tests.id('cancelled event')
    and organization.label = 'A event'
    and host.display_name = 'Hal Host'
    and event.going_count = 0
$$, :everyone);

select tests.matrix_row('M02', 'view A''s draft event', $$
  select title from public.events where id = tests.id('draft event')
$$, :managers);
select tests.matrix_row('M02', 'view who hosts A''s draft event', $$
  select display_name from public.event_hosts where event_id = tests.id('draft event')
$$, :managers);

-- The Auth service creates accounts and sessions. The database's part is that a new account gets
-- a profile with the plain role, and that its session reads it.
select tests.create_user('00000000-0000-0000-0000-0000000000b1', 'new@example.test');
select tests.act_as('00000000-0000-0000-0000-0000000000b1');
select (select role from public.profiles where id = auth.uid()) as new_role \gset
select tests.act_as_owner();
select tests.record(is(
  :'new_role'::text, 'user', 'M03 visitor can create an account and sign in, as a plain user'
));
select tests.record(skip('M03 ' || who || ' n/a: already has an account', 1))
from unnest(:signed_in) as who;

-- 4 to 7: going ----------------------------------------------------------------------------------

select tests.matrix_row('M04', 'mark themselves as going', $$
  insert into public.rsvps (event_id, user_id)
  values (tests.id('event without rsvps'), auth.uid())
$$, :signed_in);
select tests.matrix_row('M04', 'unmark themselves as going', $$
  delete from public.rsvps where event_id = tests.id('published event') and user_id = auth.uid()
$$, :signed_in);

select tests.matrix_row('M05', 'mark another person as going', $$
  insert into public.rsvps (event_id, user_id)
  values (tests.id('event without rsvps'), tests.id('co-host in A and B'))
$$, :nobody);
select tests.by_sql('M05', 'mark another person as going', $$
  insert into public.rsvps (event_id, user_id)
  values (tests.id('event without rsvps'), tests.id('co-host in A and B'))
$$);
select tests.matrix_row('M05', 'unmark another person as going', $$
  delete from public.rsvps
  where event_id = tests.id('published event') and user_id = tests.id('co-host in A and B')
$$, :nobody);
select tests.by_sql('M05', 'unmark another person as going', $$
  delete from public.rsvps
  where event_id = tests.id('published event') and user_id = tests.id('co-host in A and B')
$$);

-- Reading someone else's is row 21.
select tests.matrix_row('M06', 'see their own RSVPs', $$
  select event_id from public.rsvps where user_id = auth.uid()
$$, :signed_in);

select tests.matrix_row('M07', 'see who is going to A''s event', $$
  select display_name from public.event_attendees(tests.id('published event'))
$$, :managers, rows => 6);
-- The co-host went, and the host marked it.
insert into public.attendance_verifications (event_id, user_id, verified_by)
values (tests.id('published event'), tests.id('co-host in A and B'), tests.id('host'));
select tests.matrix_row('M07', 'see who attended A''s event', $$
  select display_name from public.event_attendees(tests.id('published event')) where verified
$$, :managers);
select tests.matrix_row('M07', 'read the attendance records of A''s event', $$
  select user_id from public.attendance_verifications
  where event_id = tests.id('published event') and user_id = tests.id('co-host in A and B')
$$, :managers);

-- 8 to 13: managing events -----------------------------------------------------------------------

select tests.matrix_row('M08', 'create an event for A', $$
  insert into public.events (organization_id, title, category_id, location, starts_at, ends_at)
  values (
    tests.id('organization A'), 'New event', tests.id('category'), 'Test room',
    now() + interval '1 day', now() + interval '2 days'
  )
$$, :managers);

select tests.matrix_row('M09', 'edit A''s event', $$
  update public.events set title = 'Edited' where id = tests.id('published event')
$$, :managers);
select tests.matrix_row('M09', 'cancel A''s event', $$
  update public.events set status = 'cancelled' where id = tests.id('published event')
$$, :managers);

select tests.matrix_row('M10', 'move A''s event to B', $$
  update public.events set organization_id = tests.id('organization B')
  where id = tests.id('draft event')
$$, :admin);
-- The policies alone would let this person through: they manage the event and belong to B.
select tests.record(matches(
  tests.outcome('co-host in A and B', $$
    update public.events set organization_id = tests.id('organization B')
    where id = tests.id('draft event')
  $$),
  '^error 42501:',
  'M10 host who also belongs to B cannot move A''s event to B'
));

select tests.matrix_row('M11', 'delete A''s event permanently', $$
  delete from public.events where id = tests.id('published event')
$$, :admin);

select tests.matrix_row('M12', 'upload a flyer for A''s event', $$
  insert into storage.objects (bucket_id, name)
  values (
    'flyers', tests.id('organization A') || '/' || tests.id('published event') || '/new.webp'
  )
$$, :managers);
select tests.matrix_row('M12', 'replace a flyer of A''s event', $$
  update storage.objects set metadata = '{"size": 1}'
  where bucket_id = 'flyers'
    and name = tests.id('organization A') || '/' || tests.id('published event') || '/old.webp'
$$, :managers);

select tests.matrix_row('M13', 'add a member of A as host of A''s event', $$
  insert into public.event_hosts (event_id, user_id)
  values (tests.id('published event'), tests.id('member of A'))
$$, :managers);
select tests.matrix_row('M13', 'remove a host from A''s event', $$
  delete from public.event_hosts
  where event_id = tests.id('published event') and user_id = tests.id('co-host in A and B')
$$, :managers);
-- 23514: the membership rule stops the people who may otherwise add hosts.
select tests.matrix_row('M13', 'add someone outside A as host of A''s event', $$
  insert into public.event_hosts (event_id, user_id)
  values (tests.id('published event'), tests.id('member of B'))
$$, :nobody, refusals => array['42501', '23514']);

-- 14 and 15: attendance --------------------------------------------------------------------------

-- Attendance is marked from 30 minutes before the start, so the published event is now under way.
-- A student outside the columns is going to it.
update public.events
set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour'
where id = tests.id('published event');
select tests.create_user(tests.id('student'), 'sam@example.test', '{"name": "Sam Student"}');
insert into public.rsvps (event_id, user_id)
values (tests.id('published event'), tests.id('student'));

select tests.matrix_row('M14', 'mark a student as attended at A''s event', $$
  insert into public.attendance_verifications (event_id, user_id)
  values (tests.id('published event'), tests.id('student'))
$$, :hosts);

insert into public.attendance_verifications (event_id, user_id, verified_by)
values (tests.id('published event'), tests.id('student'), tests.id('host'));
select tests.matrix_row('M14', 'undo a student''s attendance at A''s event', $$
  delete from public.attendance_verifications
  where event_id = tests.id('published event') and user_id = tests.id('student')
$$, :hosts);
-- Out of the way of rows 21 and 22.
delete from public.attendance_verifications where user_id = tests.id('student');

-- Everyone with an account is going. 23514: the host and the admin pass every policy, and the rule
-- that the verifier is someone else stops them.
select tests.matrix_row('M15', 'mark themselves as attended', $$
  insert into public.attendance_verifications (event_id, user_id)
  values (tests.id('published event'), auth.uid())
$$, :nobody, refusals => array['42501', '23514']);

-- 16 and 17: organizations and their members -----------------------------------------------------

select tests.matrix_row('M16', 'create an organization', $$
  insert into public.organizations (name, label, color_key)
  values ('Test Org New', 'New event', 'green')
$$, :admin);
select tests.matrix_row('M16', 'edit organization A', $$
  update public.organizations set name = 'Test Org Renamed' where id = tests.id('organization A')
$$, :admin);
select tests.matrix_row('M16', 'archive organization A', $$
  update public.organizations set is_archived = true where id = tests.id('organization A')
$$, :admin);
select tests.matrix_row('M16', 'delete organization A', $$
  delete from public.organizations where id = tests.id('organization A')
$$, :admin);

select tests.matrix_row('M17', 'add a member to A', $$
  insert into public.memberships (organization_id, user_id)
  values (tests.id('organization A'), tests.id('user'))
$$, :admin);
select tests.matrix_row('M17', 'remove a member from A', $$
  delete from public.memberships
  where organization_id = tests.id('organization A') and user_id = tests.id('co-host in A and B')
$$, :admin);

-- 18 to 22: people -------------------------------------------------------------------------------

-- Everyone reads their own row (row 20 needs it), so the list is of the five others in the cast.
select tests.matrix_row('M18', 'list the other users with name and email', $$
  select display_name, email
  from public.profiles
  where id <> auth.uid()
    and id in (
      tests.id('user'), tests.id('member of A'), tests.id('member of B'), tests.id('host'),
      tests.id('co-host in A and B'), tests.id('admin')
    )
$$, :admin, rows => 5);

select tests.matrix_row('M19', 'change their own global role through the API', $$
  update public.profiles set role = 'admin' where id = auth.uid()
$$, :nobody);
select tests.matrix_row('M19', 'change another user''s global role through the API', $$
  update public.profiles set role = 'admin' where id = tests.id('co-host in A and B')
$$, :nobody);
select tests.by_sql('M19', 'change a user''s global role', $$
  update public.profiles set role = 'admin' where id = tests.id('co-host in A and B')
$$);

select tests.matrix_row('M20', 'edit their own display name', $$
  update public.profiles set display_name = 'New Name' where id = auth.uid()
$$, :signed_in);
select tests.matrix_row('M20', 'edit another user''s display name', $$
  update public.profiles set display_name = 'New Name' where id = tests.id('co-host in A and B')
$$, :nobody);
select tests.by_sql('M20', 'edit another user''s display name', $$
  update public.profiles set display_name = 'New Name' where id = tests.id('co-host in A and B')
$$);
select tests.matrix_row('M20', 'edit their own "Show my attended events" setting', $$
  update public.profiles set show_attended = true where id = auth.uid()
$$, :signed_in);
select tests.matrix_row('M20', 'edit another user''s "Show my attended events" setting', $$
  update public.profiles set show_attended = true where id = tests.id('co-host in A and B')
$$, :nobody);
select tests.by_sql('M20', 'edit another user''s "Show my attended events" setting', $$
  update public.profiles set show_attended = true where id = tests.id('co-host in A and B')
$$);

select tests.matrix_row('M21', 'read another user''s email', $$
  select email from public.profiles where id = tests.id('co-host in A and B')
$$, :admin);
select tests.matrix_row('M21', 'read another user''s RSVPs', $$
  select event_id from public.rsvps where user_id = tests.id('co-host in A and B')
$$, :admin);
-- Managers of an event see who attended it (row 7), so the student attended an event of a third
-- organization, which nobody in the columns but the admin manages.
with organization as (
  insert into public.organizations (name, label, color_key)
  values ('Test Org C', 'C event', 'green')
  returning id
), event as (
  insert into public.events (organization_id, title, category_id, location, starts_at, ends_at)
  select id, 'C event', tests.id('category'), 'Test room', now(), now() + interval '1 hour'
  from organization
  returning id
)
insert into public.attendance_verifications (event_id, user_id)
select id, tests.id('student') from event;
select tests.matrix_row('M21', 'read another user''s attended list when not shown', $$
  select event_id from public.attendance_verifications where user_id = tests.id('student')
$$, :admin);
-- That attendance earned the student their first badge.
select tests.matrix_row('M21', 'read another user''s badges when not shown', $$
  select badge_id from public.user_badges where user_id = tests.id('student')
$$, :admin);

-- Each person in the columns attended A's event; the co-host marked them.
insert into public.attendance_verifications (event_id, user_id, verified_by)
select tests.id('published event'), tests.id(who), tests.id('co-host in A and B')
from unnest(:signed_in) as who;
select tests.matrix_row('M22', 'read their own attended list', $$
  select event_id from public.attendance_verifications where user_id = auth.uid()
$$, :signed_in);
-- It was their first, so each holds the first badge.
select tests.matrix_row('M22', 'read their own badges', $$
  select badge_id from public.user_badges where user_id = auth.uid()
$$, :signed_in);

-- 23 and 24: values only triggers write, and categories ------------------------------------------

select tests.matrix_row('M23', 'write going_count directly', $$
  update public.events set going_count = 999 where id = tests.id('published event')
$$, :nobody);
select tests.by_sql('M23', 'write going_count directly', $$
  update public.events set going_count = 999 where id = tests.id('published event')
$$);
select tests.matrix_row('M23', 'award themselves a badge directly', $$
  insert into public.user_badges (user_id, badge_id)
  select auth.uid(), id from public.badges where slug = 'attended-50'
$$, :nobody);
select tests.by_sql('M23', 'award a badge directly', $$
  insert into public.user_badges (user_id, badge_id)
  select tests.id('user'), id from public.badges where slug = 'attended-50'
$$);
select tests.matrix_row('M23', 'take away their own badge directly', $$
  delete from public.user_badges where user_id = auth.uid()
$$, :nobody);
select tests.by_sql('M23', 'take away a badge directly', $$
  delete from public.user_badges where user_id = tests.id('user')
$$);
select tests.matrix_row('M23', 'change a badge''s rule', $$
  update public.badges set threshold = 2 where slug = 'attended-1'
$$, :nobody);
select tests.by_sql('M23', 'change a badge''s rule', $$
  update public.badges set threshold = 2 where slug = 'attended-1'
$$);

select tests.matrix_row('M24', 'create a category', $$
  insert into public.categories (slug, name) values ('test-new', 'Test new')
$$, :admin);
select tests.matrix_row('M24', 'edit a category', $$
  update public.categories set name = 'Test renamed' where id = tests.id('category')
$$, :admin);
-- Events use the category above, so nobody could delete that one.
insert into public.categories (slug, name) values ('test-unused', 'Test unused');
select tests.matrix_row('M24', 'delete a category', $$
  delete from public.categories where slug = 'test-unused'
$$, :admin);

-- 25 to 29: later phases -------------------------------------------------------------------------

select tests.matrix_row('M25', 'report A''s event', $$
  insert into public.event_reports (event_id, reason)
  values (tests.id('published event'), 'The place on this event is wrong.')
$$, :signed_in);

-- Someone outside the columns has reported, so there is a report to read and resolve.
insert into public.event_reports (event_id, reporter_id, reason)
values (
  tests.id('cancelled event'), tests.id('co-host in A and B'), 'This event was never cancelled.'
);
select tests.matrix_row('M26', 'read reports', $$
  select reason from public.event_reports where event_id = tests.id('cancelled event')
$$, :admin);
select tests.matrix_row('M26', 'resolve a report', $$
  update public.event_reports set resolved_at = now()
  where event_id = tests.id('cancelled event') and resolved_at is null
$$, :admin);
-- The published event is under way since row 14, so its verification window is open. Everyone but
-- the host, who may not request at their own event, can ask; no RSVP is needed.
select tests.matrix_row('M27', 'request attendance for themselves at A''s event', $$
  insert into public.attendance_requests (event_id) values (tests.id('published event'))
$$, array['user', 'member of B', 'member of A', 'admin']);
select tests.matrix_row('M27', 'request attendance for another person at A''s event', $$
  insert into public.attendance_requests (event_id, user_id)
  values (tests.id('published event'), tests.id('student'))
$$, :nobody);
select tests.by_sql('M27', 'record an attendance request for another person', $$
  insert into public.attendance_requests (event_id, user_id)
  values (tests.id('published event'), tests.id('student'))
$$);

-- The student, who is outside the columns, asked the hosts to confirm they were there.
insert into public.attendance_requests (event_id, user_id)
values (tests.id('published event'), tests.id('student'));
select tests.matrix_row('M28', 'see attendance requests for A''s event', $$
  select user_id from public.attendance_requests
  where event_id = tests.id('published event') and user_id = tests.id('student')
$$, :hosts);
select tests.matrix_row('M28', 'see who requested attendance at A''s event', $$
  select display_name from public.event_attendance_requests(tests.id('published event'))
  where display_name = 'Sam Student'
$$, :hosts);
select tests.matrix_row('M28', 'accept an attendance request for A''s event', $$
  select decision
  from public.accept_attendance_request(
    tests.id('published event'), tests.id('student')
  ) as decision
  where decision = 'accepted'
$$, :hosts);
select tests.matrix_row('M28', 'decline an attendance request for A''s event', $$
  select decision
  from public.decline_attendance_request(
    tests.id('published event'), tests.id('student')
  ) as decision
  where decision = 'declined'
$$, :hosts);
-- Row 15 again: nobody decides their own request, the host and the admin included.
insert into public.attendance_requests (event_id, user_id)
select tests.id('published event'), tests.id(who)
from unnest(array['user', 'member of B', 'member of A', 'admin']) as who;
select tests.matrix_row('M28', 'accept their own attendance request', $$
  select public.accept_attendance_request(tests.id('published event'), auth.uid())
$$, :nobody);

select tests.matrix_row('M29', 'read another user''s display name', $$
  select display_name from public.person_profile(tests.id('student'))
  where display_name = 'Sam Student'
$$, :signed_in);
-- The student, who attended only C's draft so far (row 21), was checked in at A's event and turned
-- on "Show my attended events on my profile". The draft stays out of the list.
insert into public.attendance_verifications (event_id, user_id, verified_by)
values (tests.id('published event'), tests.id('student'), tests.id('host'));
update public.profiles set show_attended = true where id = tests.id('student');
select tests.matrix_row('M29', 'read another user''s attended list when shown', $$
  select title from public.person_attended_events(tests.id('student'))
$$, :signed_in);
select tests.matrix_row('M29', 'read another user''s badges when shown', $$
  select name from public.person_badges(tests.id('student')) where name = 'First event'
$$, :signed_in);

select tests.matrix_row('M30', 'add an Instagram post', $$
  insert into public.instagram_posts (url, sort_order)
  values ('https://www.instagram.com/p/MatrixNew1/', 1)
$$, :admin);
-- Someone outside the columns added a post, so there is one to read, move and remove.
insert into public.instagram_posts (url, sort_order)
values ('https://www.instagram.com/p/MatrixOld1/', 2);
select tests.matrix_row('M30', 'read the Instagram posts', $$
  select url from public.instagram_posts where url = 'https://www.instagram.com/p/MatrixOld1/'
$$, array['visitor', 'user', 'member of B', 'member of A', 'host', 'admin']);
select tests.matrix_row('M30', 'reorder an Instagram post', $$
  update public.instagram_posts set sort_order = 3
  where url = 'https://www.instagram.com/p/MatrixOld1/'
$$, :admin);
select tests.matrix_row('M30', 'remove an Instagram post', $$
  delete from public.instagram_posts where url = 'https://www.instagram.com/p/MatrixOld1/'
$$, :admin);

-- Row 31: a person deletes their own account through the delete-account Edge Function, which takes
-- the account from their verified token and deletes it with the service role (its Deno tests). The
-- database's part is that no client deletes an account directly, nor reads what stops a deletion.
select tests.matrix_row('M31', 'delete their own account directly through the API', $$
  delete from public.profiles where id = auth.uid()
$$, :nobody);
select tests.matrix_row('M31', 'list what stops their own account''s deletion', $$
  select * from public.account_deletion_blockers(auth.uid())
$$, :nobody);
select tests.by_sql('M31', 'delete an account', $$
  delete from auth.users where id = tests.id('user')
$$);

-- One line per cell, on stderr, where the test runner lets it through.
select string_agg(line, E'\n' order by id) as report from tests.report \gset
\warn :report

select * from finish();
rollback;
