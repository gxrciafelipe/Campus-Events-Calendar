-- Notifications: people keep their own push subscriptions and settings; the reminder log and the
-- list of who is due belong to the service role.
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
\set day_early '''00000000-0000-0000-0000-0000000000e1'''
\set day_noon '''00000000-0000-0000-0000-0000000000e2'''
\set day_late '''00000000-0000-0000-0000-0000000000e3'''
\set day_cancelled '''00000000-0000-0000-0000-0000000000e4'''
\set eve_late '''00000000-0000-0000-0000-0000000000e5'''
\set next_day '''00000000-0000-0000-0000-0000000000e6'''
\set b_day '''00000000-0000-0000-0000-0000000000e7'''
\set campus_today '''00000000-0000-0000-0000-0000000000e8'''
\set uma_endpoint '''https://push.example.test/uma'''
\set bob_endpoint '''https://push.example.test/bob'''

select no_plan();

-- Everything after this call runs as the send-reminders Edge Function does.
grant usage on schema tests to service_role;
create function tests.act_as_service_role()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end;
$$;

-- Structure -------------------------------------------------------------------------------------

select ok(
  (select bool_and(relrowsecurity) from pg_catalog.pg_class
   where oid in (
     'public.push_subscriptions'::regclass,
     'public.notification_settings'::regclass,
     'public.reminder_log'::regclass
   )),
  'RLS is on for all three tables'
);

select table_privs_are(
  'public', name, 'anon', '{}'::text[], 'anon has no table privileges on ' || name
)
from unnest(array['push_subscriptions', 'notification_settings', 'reminder_log']) as name;

select table_privs_are(
  'public', 'push_subscriptions', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole of push_subscriptions'
);
select table_privs_are(
  'public', 'notification_settings', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole of notification_settings'
);
select table_privs_are(
  'public', 'reminder_log', 'authenticated', '{}'::text[],
  'authenticated has no table privileges on reminder_log'
);

select results_eq(
  $$
    select c.relname::text collate "default" || ' ' || a.attname::text collate "default"
      || ' ' || r.rolname || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid in (
        'public.push_subscriptions'::regclass,
        'public.notification_settings'::regclass,
        'public.reminder_log'::regclass
      )
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array[
    'notification_settings push_enabled authenticated INSERT',
    'notification_settings push_enabled authenticated UPDATE',
    'push_subscriptions auth_key authenticated INSERT',
    'push_subscriptions endpoint authenticated INSERT',
    'push_subscriptions p256dh authenticated INSERT'
  ],
  'clients write only the subscription and push_enabled, and nothing in reminder_log'
);

select col_is_pk(
  'public', 'reminder_log', array['event_id', 'user_id', 'channel'],
  'reminder_log is unique on event, person and channel'
);
select col_is_pk(
  'public', 'notification_settings', 'user_id', 'one settings row per person'
);

select isnt_definer(
  'public', 'reminders_due', array['date'], 'reminders_due() runs with the caller''s rights'
);
select volatility_is(
  'public', 'reminders_due', array['date'], 'stable', 'reminders_due() is stable'
);
select is(
  (select proconfig from pg_catalog.pg_proc
   where oid = 'public.reminders_due(date)'::regprocedure),
  array['search_path=""'],
  'reminders_due() has a fixed, empty search_path'
);
select function_privs_are(
  'public', 'reminders_due', array['date'], role, '{}'::text[],
  role || ' cannot call reminders_due()'
)
from unnest(array['anon', 'authenticated']) as role;
select function_privs_are(
  'public', 'reminders_due', array['date'], 'service_role', array['EXECUTE'],
  'service_role can call reminders_due()'
);

-- People, organizations and events ---------------------------------------------------------------
-- Hal hosts A's events, Bob hosts B's. The digest day is 2031-06-10 on campus (Detroit, UTC-4 in
-- June), far from any daylight saving change.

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
  event.starts_at, event.starts_at + interval '2 hours'
from (
  values
    -- Campus midnight is 04:00 UTC, so these three are on the 10th on campus.
    (:day_early::uuid, :org_a::uuid, 'Just after midnight', '2031-06-10 00:30-04'::timestamptz),
    (:day_noon, :org_a, 'At noon', '2031-06-10 12:00-04'),
    -- The 11th in UTC, still the 10th on campus.
    (:day_late, :org_a, 'Late at night', '2031-06-10 23:30-04'),
    (:day_cancelled, :org_a, 'Cancelled', '2031-06-10 15:00-04'),
    -- The 10th in UTC, but the 9th on campus.
    (:eve_late, :org_a, 'The night before', '2031-06-09 23:30-04'),
    (:next_day, :org_a, 'The next day', '2031-06-11 09:00-04'),
    (:b_day, :org_b, 'B at noon', '2031-06-10 12:30-04'),
    -- Today on campus, whatever the hour the test runs.
    (
      :campus_today, :org_a, 'Today on campus',
      ((now() at time zone 'America/Detroit')::date + time '12:00') at time zone 'America/Detroit'
    )
) as event (id, organization_id, title, starts_at);

insert into public.event_hosts (event_id, user_id)
select id, :hal from public.events where organization_id = :org_a;
insert into public.event_hosts (event_id, user_id) values (:b_day, :bob);
update public.events set status = 'published' where organization_id in (:org_a, :org_b);

-- Uma goes to everything. Uli goes to two events but has push off. Ana goes to noon with push on
-- and no subscription. Bob goes to noon and B's event. Hal goes to nothing.
insert into public.rsvps (event_id, user_id)
select event.id, :uma from public.events as event where organization_id in (:org_a, :org_b);
insert into public.rsvps (event_id, user_id) values
  (:day_noon, :uli), (:day_late, :uli),
  (:day_noon, :ana),
  (:day_noon, :bob), (:b_day, :bob);

update public.events set status = 'cancelled' where id = :day_cancelled;

-- Subscriptions -----------------------------------------------------------------------------------

create function tests.subscribe(endpoint text)
returns text
language sql
as $$
  select format(
    'insert into public.push_subscriptions (endpoint, p256dh, auth_key)
     values (%L, %L, %L) returning user_id',
    endpoint, 'p256dh-key', 'auth-secret'
  );
$$;

select tests.act_as(:bob);
select results_eq(
  tests.subscribe(:bob_endpoint), array[:bob::uuid],
  'member of B subscribes, and the row is theirs'
);

select tests.act_as(:uma);
select results_eq(
  tests.subscribe(:uma_endpoint), array[:uma::uuid], 'user subscribes, and the row is theirs'
);
select results_eq(
  format(
    'select user_id, endpoint, p256dh, auth_key, platform from public.push_subscriptions'
  ),
  format(
    'values (%L::uuid, %L::text, %L::text, %L::text, %L::text)',
    :uma, :uma_endpoint, 'p256dh-key', 'auth-secret', 'web'
  ),
  'user reads only their own subscription, as a web one'
);
select throws_ok(
  tests.subscribe(:uma_endpoint), '23505', null,
  'the same browser cannot subscribe twice for the same person'
);
select isnt_empty(
  tests.subscribe('https://push.example.test/uma-phone'),
  'user subscribes from a second browser'
);
select throws_ok(
  tests.subscribe(endpoint), '23514', null, 'a subscription needs ' || what
)
from (
  values ('http://push.example.test/uma', 'https'), ('', 'an endpoint'),
    ('https://push.example.test/' || repeat('x', 2048), 'an endpoint of reasonable length')
) as bad (endpoint, what);
select throws_ok(
  format(
    'insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key)
     values (%L, %L, %L, %L)',
    :bob, 'https://push.example.test/forged', 'k', 'a'
  ),
  '42501', null, 'user cannot subscribe someone else'
);
select throws_ok(
  format(
    'insert into public.push_subscriptions (endpoint, p256dh, auth_key, platform)
     values (%L, %L, %L, %L)',
    'https://push.example.test/native', 'k', 'a', 'web'
  ),
  '42501', null, 'user cannot choose the platform'
);
select throws_ok(
  format('update public.push_subscriptions set endpoint = %L', :bob_endpoint),
  '42501', null, 'user cannot edit a subscription'
);
select is_empty(
  format('delete from public.push_subscriptions where user_id = %L returning id', :bob),
  'user cannot delete someone else''s subscription'
);
select results_eq(
  format(
    'delete from public.push_subscriptions where endpoint = %L returning user_id',
    'https://push.example.test/uma-phone'
  ),
  array[:uma::uuid], 'user deletes their own subscription'
);

select tests.act_as(:root);
select is_empty(
  'select * from public.push_subscriptions', 'not even the admin reads other subscriptions'
);
select is_empty(
  'delete from public.push_subscriptions returning id',
  'not even the admin deletes other subscriptions'
);

select tests.act_as(:hal);
select is_empty(
  'select * from public.push_subscriptions', 'host reads no subscriptions of others'
);

select tests.act_as_visitor();
select throws_ok(
  'select * from public.push_subscriptions', '42501', null, 'visitor cannot read subscriptions'
);
select throws_ok(
  tests.subscribe('https://push.example.test/visitor'), '42501', null,
  'visitor cannot subscribe'
);
select throws_ok(
  'delete from public.push_subscriptions', '42501', null, 'visitor cannot delete subscriptions'
);

-- Settings ----------------------------------------------------------------------------------------

select tests.act_as(:bob);
select results_eq(
  'insert into public.notification_settings (push_enabled) values (true) returning user_id',
  array[:bob::uuid], 'member of B turns push on, and the row is theirs'
);

select tests.act_as(:uma);
select is_empty('select * from public.notification_settings', 'no settings row until one is set');
select results_eq(
  'insert into public.notification_settings (push_enabled) values (true)
   returning user_id, push_enabled, email_enabled',
  format('values (%L::uuid, true, false)', :uma),
  'user turns push on; email stays off'
);
select throws_ok(
  'insert into public.notification_settings (push_enabled) values (false)', '23505', null,
  'one settings row per person'
);
select results_eq(
  'update public.notification_settings set push_enabled = false returning user_id',
  array[:uma::uuid], 'user turns push off, changing only their own row'
);
select results_eq(
  'update public.notification_settings set push_enabled = true returning push_enabled',
  array[true], 'user turns push on again'
);
select results_eq(
  'select user_id from public.notification_settings', array[:uma::uuid],
  'user reads only their own settings'
);
select throws_ok(
  'update public.notification_settings set email_enabled = true', '42501', null,
  'user cannot turn email reminders on'
);
select throws_ok(
  format('update public.notification_settings set user_id = %L', :bob), '42501', null,
  'user cannot move their settings to someone else'
);
select throws_ok(
  format(
    'insert into public.notification_settings (user_id, push_enabled) values (%L, true)', :uli
  ),
  '42501', null, 'user cannot write settings for someone else'
);
select is_empty(
  format(
    'update public.notification_settings set push_enabled = false where user_id = %L
     returning user_id',
    :bob
  ),
  'user cannot change someone else''s settings'
);
select is_empty(
  format('delete from public.notification_settings where user_id = %L returning user_id', :bob),
  'user cannot delete someone else''s settings'
);

select tests.act_as(:root);
select is_empty(
  'select * from public.notification_settings', 'not even the admin reads other settings'
);
select is_empty(
  'update public.notification_settings set push_enabled = false returning user_id',
  'not even the admin changes other settings'
);

select tests.act_as_visitor();
select throws_ok(
  'select * from public.notification_settings', '42501', null, 'visitor cannot read settings'
);
select throws_ok(
  'insert into public.notification_settings (push_enabled) values (true)', '42501', null,
  'visitor cannot write settings'
);

-- Uli is going but has push off; Ana has push on and no subscription.
select tests.act_as(:uli);
select isnt_empty(
  tests.subscribe('https://push.example.test/uli'), 'user subscribes but leaves push off'
);
select isnt_empty(
  'insert into public.notification_settings (push_enabled) values (false) returning user_id',
  'user can save push as off'
);
select tests.act_as(:ana);
select isnt_empty(
  'insert into public.notification_settings (push_enabled) values (true) returning user_id',
  'member of A turns push on'
);
select results_eq(
  'delete from public.notification_settings returning user_id', array[:ana::uuid],
  'member of A deletes their own settings'
);
select isnt_empty(
  'insert into public.notification_settings (push_enabled) values (true) returning user_id',
  'member of A turns push on again'
);

-- The app saves the toggle with an upsert (supabase-js `upsert(..., { onConflict: 'user_id' })`).
-- This is the statement PostgREST runs for it: only push_enabled is named.
select lives_ok(
  'delete from public.notification_settings', 'member of A clears their settings'
);
select results_eq(
  'insert into public.notification_settings (push_enabled) values (true)
     on conflict (user_id) do update set push_enabled = excluded.push_enabled
     returning user_id, push_enabled',
  format('values (%L::uuid, true)', :ana),
  'the app''s upsert creates the row for the signed-in user'
);
select results_eq(
  'insert into public.notification_settings (push_enabled) values (false)
     on conflict (user_id) do update set push_enabled = excluded.push_enabled
     returning user_id, push_enabled',
  format('values (%L::uuid, false)', :ana),
  'the app''s upsert updates the same row'
);
-- Naming user_id, even one's own, is refused by the column grants.
select throws_ok(
  format(
    'insert into public.notification_settings (user_id, push_enabled) values (%L, true)
       on conflict (user_id) do update set user_id = excluded.user_id,
         push_enabled = excluded.push_enabled',
    :ana
  ),
  '42501', null,
  'an upsert that names user_id is refused, even with one''s own id'
);
select results_eq(
  'insert into public.notification_settings (push_enabled) values (true)
     on conflict (user_id) do update set push_enabled = excluded.push_enabled
     returning push_enabled',
  array[true],
  'member of A ends with push on'
);

-- The reminder log is closed to clients -------------------------------------------------------------

select tests.act_as_owner();
insert into public.reminder_log (event_id, user_id, channel) values (:day_noon, :bob, 'push');

-- The names are the fixture cast's, whose ids match the people above.
create function tests.check_log_closed(who text, event uuid, person uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as_cast(who);

  return next throws_ok(
    'select * from public.reminder_log', '42501', null, who || ' cannot read the reminder log'
  );
  return next throws_ok(
    format(
      'insert into public.reminder_log (event_id, user_id, channel) values (%L, %L, %L)',
      event, person, 'push'
    ),
    '42501', null, who || ' cannot write the reminder log'
  );
  return next throws_ok(
    'update public.reminder_log set sent_at = now()', '42501', null,
    who || ' cannot edit the reminder log'
  );
  return next throws_ok(
    'delete from public.reminder_log', '42501', null, who || ' cannot clear the reminder log'
  );

  perform tests.act_as_owner();
end;
$$;

select tests.check_log_closed(who, :day_late, :uma)
from unnest(array['visitor', 'user', 'member of B', 'host', 'admin']) as who;

select tests.act_as_owner();
select throws_ok(
  format(
    'insert into public.reminder_log (event_id, user_id, channel) values (%L, %L, %L)',
    :day_noon, :bob, 'push'
  ),
  '23505', null, 'a reminder is logged once per event, person and channel'
);
select throws_ok(
  format(
    'insert into public.reminder_log (event_id, user_id, channel) values (%L, %L, %L)',
    :day_noon, :bob, 'pigeon'
  ),
  '23514', null, 'the channel is a known one'
);

-- Who is due --------------------------------------------------------------------------------------

select tests.act_as(:uma);
select throws_ok(
  $$ select * from public.reminders_due('2031-06-10') $$, '42501', null,
  'user cannot call reminders_due()'
);
select tests.act_as(:root);
select throws_ok(
  $$ select * from public.reminders_due('2031-06-10') $$, '42501', null,
  'not even the admin can call reminders_due()'
);
select tests.act_as_visitor();
select throws_ok(
  $$ select * from public.reminders_due('2031-06-10') $$, '42501', null,
  'visitor cannot call reminders_due()'
);

select tests.act_as_service_role();
select results_eq(
  $$ select user_id, event_id from public.reminders_due('2031-06-10') $$,
  format(
    'values (%L::uuid, %L::uuid), (%L, %L), (%L, %L), (%L, %L), (%L, %L)',
    :uma, :day_early, :uma, :day_noon, :uma, :b_day, :uma, :day_late,
    :bob, :b_day
  ),
  'the day''s going events in campus time, for people with push on and a subscription, '
    || 'without cancelled events, the day before or after, or logged pairs, in order of start'
);
select results_eq(
  $$ select event_id from public.reminders_due() $$,
  format('values (%L::uuid)', :campus_today),
  'without a day, reminders_due() uses today on campus'
);
select is_empty(
  $$ select * from public.reminders_due('2031-06-12') $$, 'a day with no events has nobody due'
);

-- The service role writes the log after sending, and a second run finds nothing.
insert into public.reminder_log (event_id, user_id, channel)
select event_id, user_id, 'push' from public.reminders_due('2031-06-10');
select is_empty(
  $$ select * from public.reminders_due('2031-06-10') $$,
  'once logged, nobody is due again that day'
);

-- A pair with no log row is due, whenever the RSVP was made; the sender acts only at 08:00, so a
-- later RSVP gets no second digest.
select tests.act_as_owner();
insert into public.rsvps (event_id, user_id) values (:day_late, :bob);

select tests.act_as_service_role();
select results_eq(
  $$ select user_id, event_id from public.reminders_due('2031-06-10') $$,
  format('values (%L::uuid, %L::uuid)', :bob, :day_late),
  'a pair not yet logged is due, and the logged ones stay out'
);

select tests.act_as_owner();
delete from public.notification_settings where user_id = :bob;

select tests.act_as_service_role();
select is_empty(
  $$ select * from public.reminders_due('2031-06-10') $$,
  'deleting the settings row turns reminders off'
);

-- When people and events go -----------------------------------------------------------------------

select tests.act_as_owner();
delete from public.events where id = :day_noon;
select is_empty(
  format('select * from public.reminder_log where event_id = %L', :day_noon),
  'the log goes with its event'
);
delete from auth.users where id = :uma;
select is_empty(
  format(
    'select 1 from public.push_subscriptions where user_id = %1$L
     union all select 1 from public.notification_settings where user_id = %1$L
     union all select 1 from public.reminder_log where user_id = %1$L',
    :uma
  ),
  'subscriptions, settings and log rows go with the account'
);

select * from finish();

rollback;
