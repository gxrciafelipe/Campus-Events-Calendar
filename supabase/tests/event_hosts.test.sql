-- Event hosts: managed by the event's organization, always members of it, never zero once published.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set ana '''00000000-0000-0000-0000-0000000000a2'''
\set bob '''00000000-0000-0000-0000-0000000000a3'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set ann '''00000000-0000-0000-0000-0000000000a5'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set org_b '''00000000-0000-0000-0000-0000000000f2'''
\set cat '''00000000-0000-0000-0000-0000000000c1'''
\set a_draft '''00000000-0000-0000-0000-0000000000e1'''
\set a_pub '''00000000-0000-0000-0000-0000000000e2'''
\set a_cancelled '''00000000-0000-0000-0000-0000000000e3'''
\set a_past '''00000000-0000-0000-0000-0000000000e4'''
\set b_pub '''00000000-0000-0000-0000-0000000000e5'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select table_privs_are(
  'public', 'event_hosts', 'anon', array['SELECT'], 'anon can only read event hosts'
);
select table_privs_are(
  'public', 'event_hosts', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole table'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.event_hosts'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array['authenticated event_id INSERT', 'authenticated user_id INSERT'],
  'clients can name only the event and the person, and edit nothing'
);

-- People, organizations and events ---------------------------------------------------------------
-- Ana and Ann are in A, Bob is in B, Uma is in none. Root is an admin without memberships.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:ana, 'ana@example.test', '{"name": "Ana Member"}');
select tests.create_user(:ann, 'ann@example.test', '{"name": "Ann Member"}');
select tests.create_user(:bob, 'bob@example.test', '{"name": "Bob Member"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key) values
  (:org_a, 'Test Org A', 'A event', 'teal'),
  (:org_b, 'Test Org B', 'B event', 'slate');
insert into public.memberships (organization_id, user_id)
values (:org_a, :ana), (:org_a, :ann), (:org_b, :bob);
insert into public.categories (id, slug, name) values (:cat, 'test-category', 'Test category');

insert into public.events (id, organization_id, title, category_id, location, starts_at, ends_at)
select
  event.id, event.organization_id, event.title, :cat, 'Test room',
  now() + event.starts_in, now() + event.starts_in + interval '1 hour'
from (
  values
    (:a_draft::uuid, :org_a::uuid, 'A draft', interval '1 day'),
    (:a_pub, :org_a, 'A published', interval '2 days'),
    (:a_cancelled, :org_a, 'A cancelled', interval '3 days'),
    (:a_past, :org_a, 'A past', interval '-3 days'),
    (:b_pub, :org_b, 'B published', interval '2 days')
) as event (id, organization_id, title, starts_in);

insert into public.event_hosts (event_id, user_id) values
  (:a_draft, :ana), (:a_pub, :ana), (:a_cancelled, :ana), (:a_past, :ana), (:b_pub, :bob);
update public.events set status = 'published' where id in (:a_pub, :a_past, :b_pub);
update public.events set status = 'cancelled' where id = :a_cancelled;

create function tests.add_host(event uuid, person uuid)
returns text
language sql
as $$
  select format(
    'insert into public.event_hosts (event_id, user_id) values (%L, %L) returning display_name',
    event, person
  );
$$;
create function tests.remove_host(event uuid, person uuid)
returns text
language sql
as $$
  select format(
    'delete from public.event_hosts where event_id = %L and user_id = %L returning user_id',
    event, person
  );
$$;

-- Visitor ---------------------------------------------------------------------------------------

select tests.act_as_visitor();

select results_eq(
  format(
    'select host.display_name || %L || event.title
     from public.event_hosts as host join public.events as event on event.id = host.event_id
     where event.organization_id in (%L, %L)
     order by event.title',
    ': ', :org_a, :org_b
  ),
  array[
    'Ana Member: A cancelled', 'Ana Member: A past', 'Ana Member: A published',
    'Bob Member: B published'
  ],
  'visitor reads the host names of published and cancelled events'
);
select is_empty(
  format('select * from public.event_hosts where event_id = %L', :a_draft),
  'visitor cannot see the hosts of a draft'
);
select throws_ok(
  tests.add_host(:a_pub, :ann), '42501', null, 'visitor cannot add a host'
);
select throws_ok(
  'delete from public.event_hosts', '42501', null, 'visitor cannot remove hosts'
);

-- User without memberships, and member of B, toward A's events --------------------------------------

select tests.act_as_owner();

create function tests.check_outsider(who text, person uuid, draft uuid, pub uuid, member uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);

  return next is_empty(
    format('select * from public.event_hosts where event_id = %L', draft),
    who || ' cannot see the hosts of a draft of A'
  );
  return next isnt_empty(
    format('select * from public.event_hosts where event_id = %L', pub),
    who || ' sees the hosts of a published event of A'
  );
  return next throws_ok(
    tests.add_host(pub, person), '42501', null, who || ' cannot make themselves host of an event of A'
  );
  -- The same error as above: it must not reveal who belongs to A.
  return next throws_ok(
    tests.add_host(pub, member), '42501', null, who || ' cannot add a member of A as host'
  );
  return next is_empty(
    format('delete from public.event_hosts where event_id = %L returning user_id', pub),
    who || ' cannot remove hosts from an event of A'
  );

  perform tests.act_as_owner();
end;
$$;

select * from tests.check_outsider('user', :uma, :a_draft, :a_pub, :ann);
select * from tests.check_outsider('member of B', :bob, :a_draft, :a_pub, :ann);

-- Member of A -----------------------------------------------------------------------------------

select tests.act_as(:ana);

select isnt_empty(
  format('select * from public.event_hosts where event_id = %L', :a_draft),
  'member of A sees the hosts of a draft of A'
);
select results_eq(
  tests.add_host(:a_pub, :ann),
  array['Ann Member'], 'member of A can add another member as host, and the name is filled in'
);
select throws_ok(
  tests.add_host(:a_pub, :ann), '23505', null, 'the same host cannot be added twice'
);
select throws_ok(
  tests.add_host(:a_pub, person),
  '23514', 'A host must be a member of the organization that runs the event.',
  who || ' cannot be a host of an event of A'
)
from (
  values (:uma::uuid, 'a user without memberships'), (:bob, 'a member of B'),
    (:root, 'an admin who is not a member')
) as outsider (person, who);
select throws_ok(
  tests.add_host(:a_pub, gen_random_uuid()), null, null, 'a person who does not exist cannot be host'
);
select throws_ok(
  tests.add_host(:b_pub, :ana), '42501', null, 'member of A cannot add a host to an event of B'
);
select is_empty(
  tests.remove_host(:b_pub, :bob), 'member of A cannot remove a host from an event of B'
);
select throws_ok(
  format(
    'insert into public.event_hosts (event_id, user_id, display_name) values (%L, %L, %L)',
    :a_draft, :ann, 'Somebody Else'
  ),
  '42501', null, 'a member cannot choose the name a host is shown with'
);
select throws_ok(
  $$ update public.event_hosts set display_name = 'Somebody Else' $$,
  '42501', null, 'a member cannot edit the name a host is shown with'
);

-- The last host ---------------------------------------------------------------------------------

select results_eq(
  tests.remove_host(:a_pub, :ann),
  array[:ann::uuid], 'member of A can remove a host while another one stays'
);
select throws_ok(
  tests.remove_host(:a_pub, :ana),
  '23514', 'The last host of a published event cannot be removed.',
  'the last host of a published event cannot be removed'
);
select throws_ok(
  tests.remove_host(:a_past, :ana),
  '23514', null, 'the last host of a past published event cannot be removed either'
);
select lives_ok(tests.add_host(:a_pub, :ann), 'member of A adds the second host again');
select throws_ok(
  format('delete from public.event_hosts where event_id = %L', :a_pub),
  '23514', null, 'all hosts of a published event cannot be removed at once'
);
select isnt_empty(tests.remove_host(:a_pub, :ann), 'member of A removes the second host again');
select isnt_empty(tests.remove_host(:a_draft, :ana), 'a draft can lose its last host');
select isnt_empty(tests.remove_host(:a_cancelled, :ana), 'a cancelled event can lose its last host');
select throws_ok(
  format($$ update public.events set status = 'published' where id = %L $$, :a_cancelled),
  '23514', null, 'a cancelled event without hosts cannot be published again'
);

-- Admin -----------------------------------------------------------------------------------------

select tests.act_as(:root);

select isnt_empty(tests.add_host(:a_draft, :ana), 'admin can add a host to any event');
select isnt_empty(tests.add_host(:a_draft, :ann), 'admin can add a second host');
select isnt_empty(tests.remove_host(:a_draft, :ann), 'admin can remove a host from any event');
select throws_ok(
  tests.add_host(:a_draft, :bob),
  '23514', null, 'not even an admin can add a host from another organization'
);
select throws_ok(
  tests.remove_host(:a_pub, :ana),
  '23514', null, 'not even an admin can remove the last host of a published event'
);

-- Names follow the profile ------------------------------------------------------------------------

select tests.act_as(:ana);

update public.profiles set display_name = 'Ana Renamed' where id = :ana;

select tests.act_as_visitor();

select results_eq(
  format('select distinct display_name from public.event_hosts where user_id = %L', :ana),
  array['Ana Renamed'], 'a new display name reaches every event the person hosts'
);
select results_eq(
  format('select display_name from public.event_hosts where event_id = %L', :b_pub),
  array['Bob Member'], 'other hosts keep their names'
);

-- Removing a membership ---------------------------------------------------------------------------

select tests.act_as_owner();

-- Ann hosts next to Ana, alone on a draft, and on an event of B, where she is also a member.
insert into public.memberships (organization_id, user_id) values (:org_b, :ann);
insert into public.event_hosts (event_id, user_id)
values (:a_pub, :ann), (:a_past, :ann), (:a_cancelled, :ann), (:b_pub, :ann);

select tests.act_as(:root);

select isnt_empty(
  format(
    'delete from public.memberships where organization_id = %L and user_id = %L returning user_id',
    :org_a, :ann
  ),
  'admin can remove a member who hosts events'
);

select tests.act_as_owner();

select set_eq(
  format('select event_id from public.event_hosts where user_id = %L', :ann),
  format('values (%L::uuid), (%L::uuid)', :a_past, :b_pub),
  'a removed member stops hosting upcoming events of A, and keeps past ones and those of B'
);

select tests.act_as(:root);

select throws_ok(
  format(
    'delete from public.memberships where organization_id = %L and user_id = %L', :org_a, :ana
  ),
  '23514', 'The last host of a published event cannot be removed.',
  'a membership cannot be removed while it would leave an upcoming published event without hosts'
);

select tests.act_as_owner();

select ok(
  exists (select 1 from public.memberships where organization_id = :org_a and user_id = :ana)
  and exists (select 1 from public.event_hosts where event_id = :a_draft and user_id = :ana),
  'the refused removal changes nothing'
);

-- Deleting an account -----------------------------------------------------------------------------

select throws_ok(
  format('delete from auth.users where id = %L', :ana),
  '23514', null, 'the only host of an upcoming published event cannot be deleted'
);

update public.events set status = 'cancelled' where id = :a_pub;
delete from public.event_hosts where event_id = :a_past and user_id = :ann;

select lives_ok(
  format('delete from auth.users where id = %L', :ana),
  'an account can be deleted when its only published events have already started'
);
select is_empty(
  format('select * from public.event_hosts where user_id = %L', :ana),
  'deleting an account deletes its host rows'
);
select is(
  (select status from public.events where id = :a_past),
  'published', 'the past event stays'
);

select * from finish();

rollback;
