-- Deleting an account (T49): what stops it, what goes with it, what stays, and that every going
-- count stays exact. One person, Dee, has a row of every kind; Hal and Sam show what is kept.
--
-- The delete-account Edge Function deletes the auth user through the Auth server, which runs
-- `delete from auth.users`. These tests run the same statement as the database owner: the cascades
-- are foreign key actions, which ignore RLS and run with the table owner's rights whoever deletes.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set dee '''00000000-0000-0000-0000-0000000000d1'''
\set hal '''00000000-0000-0000-0000-0000000000d2'''
\set sam '''00000000-0000-0000-0000-0000000000d3'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set cat '''00000000-0000-0000-0000-0000000000c1'''
-- Upcoming and published: co-hosted by Dee and Hal; hosted by Dee alone. Upcoming draft and
-- cancelled events hosted by Dee alone. Published and under way, hosted by Dee alone. Published and
-- over, hosted by Dee alone.
\set shared '''00000000-0000-0000-0000-0000000000e1'''
\set alone '''00000000-0000-0000-0000-0000000000e2'''
\set draft '''00000000-0000-0000-0000-0000000000e3'''
\set cancelled '''00000000-0000-0000-0000-0000000000e4'''
\set started '''00000000-0000-0000-0000-0000000000e5'''
\set past '''00000000-0000-0000-0000-0000000000e6'''

select no_plan();

grant usage on schema tests to service_role;

-- Everything after this call runs as the Edge Function does: with the service role.
create function tests.act_as_service_role()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end;
$$;

-- Events of this test whose stored going_count differs from their RSVPs. Empty when exact.
create function tests.wrong_going_counts()
returns table (event_id uuid, going_count integer, rsvps bigint)
language sql
as $$
  select event.id, event.going_count, count(rsvp.user_id)
  from public.events as event
  left join public.rsvps as rsvp on rsvp.event_id = event.id
  where event.id::text like '00000000-0000-0000-0000-0000000000e_'
  group by event.id
  having event.going_count <> count(rsvp.user_id);
$$;

-- Structure -------------------------------------------------------------------------------------

select function_privs_are(
  'public', 'account_deletion_blockers', array['uuid'], rolname, '{}'::text[],
  rolname || ' cannot call account_deletion_blockers()'
)
from (values ('anon'), ('authenticated')) as r (rolname);
select ok(
  has_function_privilege('service_role', 'public.account_deletion_blockers(uuid)', 'execute'),
  'the service role can call account_deletion_blockers()'
);
select ok(
  not has_table_privilege(rolname, 'public.profiles', 'delete')
    and not has_table_privilege(rolname, 'auth.users', 'delete'),
  rolname || ' cannot delete an account directly: only the Edge Function does, by token'
)
from (values ('anon'), ('authenticated')) as r (rolname);

-- Setup -----------------------------------------------------------------------------------------

select tests.create_user(:dee, 'dee@example.test', '{"name": "Dee Leaving"}');
select tests.create_user(:hal, 'hal@example.test', '{"name": "Hal Staying"}');
select tests.create_user(:sam, 'sam@example.test', '{"name": "Sam Student"}');

insert into public.organizations (id, name, label, color_key)
values (:org_a, 'Test Org A', 'A event', 'teal');
insert into public.categories (id, slug, name) values (:cat, 'test-category', 'Test category');
insert into public.memberships (organization_id, user_id, added_by) values
  (:org_a, :dee, null),
  (:org_a, :hal, :dee);

insert into public.events (
  id, organization_id, title, category_id, location, starts_at, ends_at, created_by
) values
  (:shared, :org_a, 'Shared event', :cat, 'Room', now() + interval '1 day', now() + interval '2 days', :dee),
  (:alone, :org_a, 'Dee alone', :cat, 'Room', now() + interval '3 days', now() + interval '4 days', :hal),
  (:draft, :org_a, 'Dee draft', :cat, 'Room', now() + interval '1 day', now() + interval '2 days', :dee),
  (:cancelled, :org_a, 'Dee cancelled', :cat, 'Room', now() + interval '1 day', now() + interval '2 days', :hal),
  (:started, :org_a, 'Under way', :cat, 'Room', now() - interval '1 hour', now() + interval '1 hour', :hal),
  (:past, :org_a, 'Last week', :cat, 'Room', now() - interval '7 days', now() - interval '7 days' + interval '2 hours', :hal);

insert into public.event_hosts (event_id, user_id) values
  (:shared, :dee),
  (:shared, :hal),
  (:alone, :dee),
  (:draft, :dee),
  (:cancelled, :dee),
  (:started, :dee),
  (:past, :dee);
update public.events set status = 'published' where id in (:shared, :alone, :started, :past, :cancelled);
update public.events set status = 'cancelled' where id = :cancelled;

insert into public.rsvps (event_id, user_id) values
  (:shared, :dee), (:shared, :hal), (:shared, :sam),
  (:alone, :dee), (:alone, :sam),
  (:started, :dee), (:started, :sam),
  (:past, :dee);

-- Dee was checked in by Hal last week, and checked Sam in today. Each verification awards a badge.
insert into public.attendance_verifications (event_id, user_id, verified_by) values
  (:past, :dee, :hal),
  (:started, :sam, :dee);
-- Dee asked to be confirmed today (still pending); Dee declined a request of Hal's last week.
insert into public.attendance_requests (event_id, user_id) values (:started, :dee);
insert into public.attendance_requests (event_id, user_id, status, decided_by, decided_at)
values (:past, :hal, 'declined', :dee, now() - interval '6 days');

insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key) values
  (:dee, 'https://push.example.test/dee', 'key', 'auth'),
  (:hal, 'https://push.example.test/hal', 'key', 'auth');
insert into public.notification_settings (user_id, push_enabled) values (:dee, true), (:hal, true);
insert into public.reminder_log (event_id, user_id, channel) values
  (:past, :dee, 'push'),
  (:past, :hal, 'push');
insert into public.event_reports (event_id, reporter_id, reason)
values (:shared, :dee, 'The room on this event is wrong.');
insert into public.instagram_posts (url, sort_order, added_by)
values ('https://www.instagram.com/p/AccountGone1/', 1, :dee);

select is_empty('select * from tests.wrong_going_counts()', 'going counts are exact before');
select is(
  (select going_count from public.events where id = :shared), 3, 'three are going to the shared event'
);
select isnt_empty(
  format('select 1 from public.user_badges where user_id = %L', :dee), 'Dee holds a badge'
);

-- What stops it ---------------------------------------------------------------------------------

select tests.act_as_service_role();
select results_eq(
  format('select event_id, title from public.account_deletion_blockers(%L)', :dee),
  format('values (%L::uuid, %L::text)', :alone, 'Dee alone'),
  'the only blocker is the upcoming published event Dee hosts alone'
);
select is_empty(
  format('select * from public.account_deletion_blockers(%L)', :hal),
  'a co-host of an upcoming event is not blocked'
);
select is_empty(
  format('select * from public.account_deletion_blockers(%L)', :sam),
  'someone who hosts nothing is not blocked'
);
select tests.act_as_owner();

select throws_ok(
  format('delete from auth.users where id = %L', :dee),
  '23514', 'The last host of a published event cannot be removed.',
  'the database refuses too, whoever deletes'
);
select isnt_empty(format('select 1 from public.profiles where id = %L', :dee), 'Dee is still there');
select is_empty('select * from tests.wrong_going_counts()', 'a refused deletion changes no count');

-- A second host for that event: nothing stops Dee any more.
insert into public.event_hosts (event_id, user_id) values (:alone, :hal);
select tests.act_as_service_role();
select is_empty(
  format('select * from public.account_deletion_blockers(%L)', :dee),
  'with a co-host on every upcoming published event, nothing blocks'
);
select tests.act_as_owner();

select lives_ok(format('delete from auth.users where id = %L', :dee), 'the account is deleted');

-- What goes with it -----------------------------------------------------------------------------

select is_empty(format('select 1 from public.profiles where id = %L', :dee), 'the profile goes');
select is_empty(format('select 1 from public.rsvps where user_id = %L', :dee), 'the RSVPs go');
select is_empty(
  format('select 1 from public.memberships where user_id = %L', :dee), 'the memberships go'
);
select is_empty(
  format('select 1 from public.event_hosts where user_id = %L', :dee), 'every host row goes'
);
select is_empty(
  format('select 1 from public.attendance_verifications where user_id = %L', :dee),
  'the verifications of the person go'
);
select is_empty(
  format('select 1 from public.attendance_requests where user_id = %L', :dee),
  'the attendance requests of the person go'
);
select is_empty(format('select 1 from public.user_badges where user_id = %L', :dee), 'the badges go');
select is_empty(
  format('select 1 from public.push_subscriptions where user_id = %L', :dee),
  'the push subscriptions go'
);
select is_empty(
  format('select 1 from public.notification_settings where user_id = %L', :dee),
  'the notification settings go'
);
select is_empty(
  format('select 1 from public.reminder_log where user_id = %L', :dee), 'the reminder log goes'
);

-- Counts ----------------------------------------------------------------------------------------

select is_empty('select * from tests.wrong_going_counts()', 'every going count is still exact');
select results_eq(
  format(
    'select id, going_count from public.events where id in (%L, %L, %L, %L) order by id',
    :shared, :alone, :started, :past
  ),
  format(
    'values (%L::uuid, 2), (%L::uuid, 1), (%L::uuid, 1), (%L::uuid, 0)',
    :shared, :alone, :started, :past
  ),
  'each event Dee was going to counts one fewer'
);

-- What stays ------------------------------------------------------------------------------------

select is(
  (select count(*) from public.events where id::text like '00000000-0000-0000-0000-0000000000e_'),
  6::bigint,
  'every event stays, the ones Dee hosted and created included'
);
select results_eq(
  format('select created_by from public.events where id in (%L, %L)', :shared, :draft),
  'values (null::uuid), (null::uuid)',
  'events Dee created stay, without a creator'
);
select results_eq(
  format(
    'select status, (select count(*) from public.event_hosts where event_id = %1$L) from public.events where id = %1$L',
    :started
  ),
  $$ values ('published'::text, 0::bigint) $$,
  'an event under way that Dee hosted alone stays published, without a host'
);
select results_eq(
  format('select user_id from public.event_hosts where event_id in (%L, %L)', :shared, :alone),
  format('values (%L::uuid), (%L::uuid)', :hal, :hal),
  'the co-host keeps hosting'
);
select results_eq(
  format(
    'select user_id, verified_by from public.attendance_verifications where event_id = %L',
    :started
  ),
  format('values (%L::uuid, null::uuid)', :sam),
  'a verification Dee made stays, without a verifier'
);
select isnt_empty(
  format('select 1 from public.user_badges where user_id = %L', :sam), 'Sam keeps the badge'
);
select results_eq(
  format(
    'select status, decided_by from public.attendance_requests where event_id = %L and user_id = %L',
    :past, :hal
  ),
  $$ values ('declined'::text, null::uuid) $$,
  'a request Dee decided stays decided, without a decider'
);
select results_eq(
  format('select added_by from public.memberships where user_id = %L', :hal),
  'values (null::uuid)',
  'a membership Dee added stays'
);
select results_eq(
  'select reporter_id from public.event_reports where reason = ''The room on this event is wrong.''',
  'values (null::uuid)',
  'a report Dee sent stays, without a reporter'
);
select results_eq(
  'select added_by from public.instagram_posts where url = ''https://www.instagram.com/p/AccountGone1/''',
  'values (null::uuid)',
  'an Instagram post Dee added stays'
);
select isnt_empty(
  format(
    'select 1 from public.push_subscriptions where user_id = %1$L
     union all select 1 from public.notification_settings where user_id = %1$L
     union all select 1 from public.reminder_log where user_id = %1$L',
    :hal
  ),
  'other people keep their subscriptions, settings and log'
);

select * from finish();
rollback;
