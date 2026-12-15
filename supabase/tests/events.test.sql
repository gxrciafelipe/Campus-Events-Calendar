-- Events: everyone reads what is public; only the event's organization and the admin write.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set ana '''00000000-0000-0000-0000-0000000000a2'''
\set bob '''00000000-0000-0000-0000-0000000000a3'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set cam '''00000000-0000-0000-0000-0000000000a5'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set org_b '''00000000-0000-0000-0000-0000000000f2'''
\set org_old '''00000000-0000-0000-0000-0000000000f3'''
\set cat '''00000000-0000-0000-0000-0000000000c1'''
\set a_draft '''00000000-0000-0000-0000-0000000000e1'''
\set a_pub '''00000000-0000-0000-0000-0000000000e2'''
\set a_cancelled '''00000000-0000-0000-0000-0000000000e3'''
\set a_past '''00000000-0000-0000-0000-0000000000e4'''
\set a_empty '''00000000-0000-0000-0000-0000000000e5'''
\set b_draft '''00000000-0000-0000-0000-0000000000e6'''
\set b_pub '''00000000-0000-0000-0000-0000000000e7'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select table_privs_are('public', 'events', 'anon', array['SELECT'], 'anon can only read events');
select table_privs_are(
  'public', 'events', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole table'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname || ' ' || p.priv collate "C" as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.events'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  $$
    select 'authenticated ' || col || ' ' || priv collate "C" as line
    from unnest(array[
      'organization_id', 'title', 'description', 'category_id', 'location', 'starts_at', 'ends_at',
      'flyer_path', 'flyer_width', 'flyer_height', 'status'
    ]) as col
    cross join unnest(array['INSERT', 'UPDATE']) as priv
    order by line
  $$,
  'clients cannot write id, going_count, created_by or the timestamps'
);
select has_index('public', 'events', 'events_starts_at_idx', 'starts_at', 'starts_at is indexed');
select has_index(
  'public', 'events', 'events_organization_id_starts_at_idx',
  array['organization_id', 'starts_at'], 'organization_id and starts_at are indexed together'
);

select is_definer('public', fn, array['uuid'], fn || '() is security definer')
from unnest(array['is_event_host', 'can_manage_event']) as fn;
select volatility_is('public', fn, array['uuid'], 'stable', fn || '() is stable')
from unnest(array['is_event_host', 'can_manage_event']) as fn;
select is(proconfig, array['search_path=""'], proname || '() has a fixed, empty search_path')
from pg_catalog.pg_proc
where oid in ('public.is_event_host(uuid)'::regprocedure, 'public.can_manage_event(uuid)'::regprocedure);

-- People, organizations and events ---------------------------------------------------------------
-- Ana is in A, Bob is in B, Cam is in both, Uma is in none.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:ana, 'ana@example.test', '{"name": "Ana Member"}');
select tests.create_user(:bob, 'bob@example.test', '{"name": "Bob Member"}');
select tests.create_user(:cam, 'cam@example.test', '{"name": "Cam Both"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key, is_archived) values
  (:org_a, 'Test Org A', 'A event', 'teal', false),
  (:org_b, 'Test Org B', 'B event', 'slate', false),
  (:org_old, 'Test Org Old', 'Old event', 'brown', true);
insert into public.memberships (organization_id, user_id) values
  (:org_a, :ana), (:org_b, :bob), (:org_a, :cam), (:org_b, :cam), (:org_old, :ana);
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
    (:a_empty, :org_a, 'A without hosts', interval '4 days'),
    (:b_draft, :org_b, 'B draft', interval '1 day'),
    (:b_pub, :org_b, 'B published', interval '2 days')
) as event (id, organization_id, title, starts_in);

insert into public.event_hosts (event_id, user_id) values
  (:a_draft, :ana), (:a_pub, :ana), (:a_cancelled, :ana), (:a_past, :ana),
  (:b_draft, :bob), (:b_pub, :bob);
update public.events set status = 'published' where id in (:a_pub, :a_past, :b_pub);
update public.events set status = 'cancelled' where id = :a_cancelled;

-- The statement a client sends to create an event.
create function tests.new_event(org uuid, title text, status text default 'draft')
returns text
language sql
as $$
  select format(
    'insert into public.events
       (organization_id, title, category_id, location, starts_at, ends_at, status)
     values (%L, %L, %L, %L, now() + interval %L, now() + interval %L, %L)
     returning created_by',
    org, title, '00000000-0000-0000-0000-0000000000c1', 'Test room', '1 day', '2 days', status
  );
$$;

-- Constraints (checked as the owner, so no policy hides them) --------------------------------------

select throws_ok(
  format('update public.events set %s where id = %L', bad.change, :a_empty),
  bad.code, null, 'event rejected: ' || bad.why
)
from (
  values
    ('title = ''ab''', '23514', '2-character title'),
    ('title = repeat(''a'', 101)', '23514', '101-character title'),
    ('title = '' Padded''', '23514', 'title with a leading space'),
    ('title = E''Two\nlines''', '23514', 'title with a line break'),
    ('title = null', '23502', 'no title'),
    ('description = repeat(''a'', 4001)', '23514', '4,001-character description'),
    ('location = ''''', '23514', 'empty location'),
    ('location = repeat(''a'', 121)', '23514', '121-character location'),
    ('ends_at = starts_at', '23514', 'end equal to start'),
    ('ends_at = starts_at - interval ''1 minute''', '23514', 'end before start'),
    ('status = ''deleted''', '23514', 'unknown status'),
    ('going_count = -1', '23514', 'negative going_count'),
    ('flyer_width = 0', '23514', 'flyer with no width'),
    ('flyer_height = -1', '23514', 'flyer with a negative height'),
    ('organization_id = null', '23502', 'no organization'),
    ('category_id = null', '23502', 'no category'),
    ('category_id = gen_random_uuid()', '23503', 'unknown category')
) as bad (change, code, why);

select lives_ok(
  format('update public.events set %s where id = %L', good.change, :a_draft),
  'event accepted: ' || good.why
)
from (
  values
    ('title = repeat(''a'', 100)', '100-character title'),
    ('title = ''abc''', '3-character title'),
    ('description = repeat(''a'', 4000)', '4,000-character description'),
    ('description = E''Two\nlines''', 'description with a line break'),
    ('location = repeat(''a'', 120)', '120-character location'),
    ('title = ''A draft'', description = '''', location = ''Test room''', 'the original values')
) as good (change, why);

-- updated_at ------------------------------------------------------------------------------------

select ok(
  (select tgenabled = 'O' from pg_catalog.pg_trigger
   where tgrelid = 'public.events'::regclass and tgname = 'events_set_updated_at'),
  'the updated_at trigger is on'
);
select results_eq(
  format(
    'update public.events set updated_at = %L where id = %L returning updated_at = now()',
    '2000-01-01', :a_draft
  ),
  array[true], 'updated_at is set by the trigger, whatever the statement says'
);

-- Visitor ---------------------------------------------------------------------------------------

select tests.act_as_visitor();

select results_eq(
  format(
    'select title from public.events where organization_id in (%L, %L) order by title',
    :org_a, :org_b
  ),
  array['A cancelled', 'A past', 'A published', 'B published'],
  'visitor reads published and cancelled events, and no drafts'
);
select ok(
  not public.is_event_host(:a_pub) and not public.can_manage_event(:a_pub),
  'both helpers are false for a visitor'
);
select throws_ok(
  tests.new_event(:org_a, 'Hacked'), '42501', null, 'visitor cannot insert an event'
);
select throws_ok(
  $$ update public.events set title = 'Hacked' $$, '42501', null, 'visitor cannot update events'
);
select throws_ok('delete from public.events', '42501', null, 'visitor cannot delete events');

-- User without memberships, and member of B, toward A's events --------------------------------------

select tests.act_as_owner();

create function tests.check_outsider(who text, person uuid, org uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);

  return next results_eq(
    format('select title from public.events where organization_id = %L order by title', org),
    array['A cancelled', 'A past', 'A published'],
    who || ' reads published and cancelled events of A, and no drafts'
  );
  return next is_empty(
    format('select id from public.events where organization_id = %L and can_manage_event(id)', org),
    who || ' can manage no event of A'
  );
  return next throws_ok(
    tests.new_event(org, 'Hacked'), '42501', null, who || ' cannot insert an event for A'
  );
  return next is_empty(
    format(
      $q$ update public.events set title = 'Hacked' where organization_id = %L returning id $q$, org
    ),
    who || ' cannot edit events of A'
  );
  return next is_empty(
    format(
      $q$ update public.events set status = 'cancelled' where organization_id = %L returning id $q$,
      org
    ),
    who || ' cannot cancel events of A'
  );
  return next is_empty(
    'delete from public.events returning id', who || ' cannot delete any event'
  );

  perform tests.act_as_owner();
end;
$$;

select * from tests.check_outsider('user', :uma, :org_a);
select * from tests.check_outsider('member of B', :bob, :org_a);

-- Member of A -----------------------------------------------------------------------------------

select tests.act_as(:ana);

select results_eq(
  format(
    'select title from public.events where organization_id in (%L, %L) order by title',
    :org_a, :org_b
  ),
  array['A cancelled', 'A draft', 'A past', 'A published', 'A without hosts', 'B published'],
  'member of A reads the drafts of A and not those of B'
);
select ok(public.can_manage_event(:a_draft), 'can_manage_event() is true toward their own event');
select ok(not public.can_manage_event(:b_pub), 'can_manage_event() is false toward an event of B');
select ok(
  not public.can_manage_event(gen_random_uuid()) and not public.can_manage_event(null),
  'can_manage_event() is false for an event that does not exist'
);
select ok(public.is_event_host(:a_pub), 'is_event_host() is true for the host');
select ok(
  not public.is_event_host(:a_empty) and not public.is_event_host(:b_pub),
  'is_event_host() is false for events hosted by nobody or by someone else'
);

select results_eq(
  tests.new_event(:org_a, 'New from Ana'),
  array[:ana::uuid], 'member of A can insert an event for A, recorded as theirs'
);
select throws_ok(
  tests.new_event(:org_b, 'Hacked'), '42501', null, 'member of A cannot insert an event for B'
);
select throws_ok(
  tests.new_event(:org_old, 'Too late'),
  '23514', 'An archived organization cannot get new events.',
  'a member cannot insert an event for their archived organization'
);
select throws_ok(
  tests.new_event(:org_a, 'Straight to published', 'published'),
  '23514', 'An event needs at least one host before it can be published.',
  'an event cannot be created as published'
);
select throws_ok(
  format(
    'insert into public.events
       (organization_id, title, category_id, location, starts_at, ends_at, created_by)
     values (%L, %L, %L, %L, now(), now() + interval %L, %L)',
    :org_a, 'Forged', :cat, 'Test room', '1 hour', :cam
  ),
  '42501', null, 'a member cannot name someone else as the creator'
);

select results_eq(
  format(
    $$
      update public.events
      set title = 'A published, edited', description = 'New', location = 'Other room',
        flyer_path = 'a/b/c.webp', flyer_width = 800, flyer_height = 1000
      where id = %L
      returning title
    $$,
    :a_pub
  ),
  array['A published, edited'], 'member of A can edit the content of an event of A'
);
select results_eq(
  format($$ update public.events set status = 'cancelled' where id = %L returning status $$, :a_pub),
  array['cancelled'], 'member of A can cancel an event of A'
);
select results_eq(
  format($$ update public.events set status = 'published' where id = %L returning status $$, :a_pub),
  array['published'], 'a cancelled event that has a host can be published again'
);
select throws_ok(
  format($$ update public.events set status = 'published' where id = %L $$, :a_empty),
  '23514', 'An event needs at least one host before it can be published.',
  'an event without hosts cannot be published'
);
select is_empty(
  format($$ update public.events set title = 'Hacked' where id = %L returning id $$, :b_pub),
  'member of A cannot edit an event of B'
);
select throws_ok(
  format('update public.events set %s where id = %L', change, :a_pub),
  '42501', null, 'member of A cannot change ' || split_part(change, ' ', 1)
)
from unnest(array[
  'going_count = 99', 'created_by = null', 'id = gen_random_uuid()', 'created_at = now()',
  'updated_at = now()'
]) as change;
select throws_ok(
  format('update public.events set organization_id = %L where id = %L', :org_b, :a_empty),
  '42501', null, 'member of A cannot move an event to B'
);
select is_empty(
  format('delete from public.events where id = %L returning id', :a_empty),
  'member of A cannot delete an event of A'
);

-- Cam belongs to both organizations, and still cannot move an event between them ---------------------

select tests.act_as(:cam);

select throws_ok(
  format('update public.events set organization_id = %L where id = %L', :org_b, :a_empty),
  '42501', 'Only an admin can move an event to another organization.',
  'a member of A and B cannot move an event from A to B'
);
select isnt_empty(
  format(
    'update public.events set organization_id = organization_id where id = %L returning id', :a_empty
  ),
  'sending the same organization back is not a move'
);

-- Admin, who belongs to no organization -------------------------------------------------------------

select tests.act_as(:root);

select is(
  (select count(*) from public.events where id in (:a_draft, :b_draft)),
  2::bigint, 'admin reads every draft'
);
select ok(
  public.can_manage_event(:a_draft) and public.can_manage_event(:b_pub),
  'can_manage_event() is true for an admin toward every event'
);
select ok(
  not public.can_manage_event(gen_random_uuid()),
  'can_manage_event() is false even for an admin when the event does not exist'
);
select ok(not public.is_event_host(:a_pub), 'is_event_host() is false for an admin who is no host');
select results_eq(
  tests.new_event(:org_b, 'New from Root'),
  array[:root::uuid], 'admin can insert an event for any organization'
);
select throws_ok(
  tests.new_event(:org_old, 'Too late'),
  '23514', null, 'not even an admin can insert an event for an archived organization'
);
select results_eq(
  format($$ update public.events set title = 'Edited' where id = %L returning title $$, :b_draft),
  array['Edited'], 'admin can edit any event'
);
select throws_ok(
  format('update public.events set %s where id = %L', change, :a_pub),
  '42501', null, 'admin cannot change ' || split_part(change, ' ', 1)
)
from unnest(array['going_count = 99', 'created_by = null']) as change;
select throws_ok(
  format($$ update public.events set status = 'published' where id = %L $$, :a_empty),
  '23514', null, 'not even an admin can publish an event without hosts'
);

-- Moving an event -------------------------------------------------------------------------------

select results_eq(
  format(
    'update public.events set organization_id = %L where id = %L returning organization_id',
    :org_b, :a_empty
  ),
  array[:org_b::uuid], 'admin can move an event to another organization'
);
select throws_ok(
  format('update public.events set organization_id = %L where id = %L', :org_b, :a_pub),
  '23514', 'Every host must be a member of the organization the event moves to.',
  'an event cannot move while a host is not a member of the new organization'
);
select lives_ok(
  format('insert into public.event_hosts (event_id, user_id) values (%L, %L)', :a_pub, :cam),
  'admin adds a host who belongs to both organizations'
);
select lives_ok(
  format('delete from public.event_hosts where event_id = %L and user_id = %L', :a_pub, :ana),
  'admin removes the host who belongs only to A'
);
select results_eq(
  format(
    'update public.events set organization_id = %L where id = %L returning status', :org_b, :a_pub
  ),
  array['published'], 'a published event can move once all its hosts belong to the new organization'
);
select throws_ok(
  format('update public.events set organization_id = %L where id = %L', :org_old, :a_empty),
  '23514', 'An archived organization cannot get new events.',
  'an event cannot move to an archived organization'
);

-- Deleting one event ----------------------------------------------------------------------------

select results_eq(
  format('delete from public.events where id = %L returning status', :a_pub),
  array['published'], 'admin can delete a published event that has a host'
);

select tests.act_as_owner();

select is_empty(
  format('select * from public.event_hosts where event_id = %L', :a_pub),
  'deleting an event deletes its hosts'
);
select is(
  (select going_count from public.events where id = :b_pub),
  0, 'going_count is untouched by the denied attempts'
);
select is_empty(
  $$ select id from public.events where title = 'Hacked' $$, 'no denied write was stored'
);

-- Archiving keeps events --------------------------------------------------------------------------

update public.organizations set is_archived = true where id = :org_b;
select tests.act_as(:bob);

select isnt_empty(
  format('select id from public.events where id = %L', :b_pub),
  'events of an archived organization stay readable'
);
select isnt_empty(
  format($$ update public.events set status = 'cancelled' where id = %L returning id $$, :b_pub),
  'members can still cancel an event of their archived organization'
);

-- Deleting an organization --------------------------------------------------------------------------

select tests.act_as_owner();

insert into public.events (
  id, organization_id, title, category_id, location, starts_at, ends_at
) values (
  :a_pub, :org_a, 'A published again', :cat, 'Test room',
  now() + interval '2 days', now() + interval '3 days'
);
insert into public.event_hosts (event_id, user_id) values (:a_pub, :ana);
update public.events set status = 'published' where id = :a_pub;

select set_eq(
  format(
    'select distinct status, starts_at > now() from public.events where organization_id = %L', :org_a
  ),
  $$ values ('draft', true), ('published', true), ('published', false), ('cancelled', true) $$,
  'A has draft, published, cancelled and past events before it is deleted'
);

select tests.act_as(:root);

select results_eq(
  format('delete from public.organizations where id = %L returning id', :org_a),
  array[:org_a::uuid], 'admin can delete an organization that has events'
);

select tests.act_as_owner();

select is_empty(
  format('select * from public.events where organization_id = %L', :org_a),
  'deleting an organization deletes all its events'
);
select is_empty(
  format(
    'select * from public.event_hosts where event_id in (%L, %L, %L, %L)',
    :a_draft, :a_pub, :a_cancelled, :a_past
  ),
  'deleting an organization deletes the hosts of its events'
);
select is(
  (select count(*) from public.events where id in (:b_draft, :b_pub)),
  2::bigint, 'events of other organizations stay'
);
select is(
  (select count(*) from public.event_hosts where event_id in (:b_draft, :b_pub)),
  2::bigint, 'hosts of other organizations stay'
);

-- Categories and accounts -------------------------------------------------------------------------

select throws_ok(
  format('delete from public.categories where id = %L', :cat),
  '23503', null, 'a category in use cannot be deleted'
);

update public.events set created_by = :uma where id = :b_draft;
delete from auth.users where id = :uma;

select results_eq(
  format('select created_by from public.events where id = %L', :b_draft),
  array[null::uuid], 'an event outlives the account that created it'
);

select * from finish();

rollback;
