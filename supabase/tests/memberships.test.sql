-- Memberships: an admin adds and removes; people read their own and their organization's list.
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

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select table_privs_are(
  'public', 'memberships', 'anon', '{}'::text[], 'anon has no table privileges'
);
select table_privs_are(
  'public', 'memberships', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole table'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.memberships'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array['authenticated organization_id INSERT', 'authenticated user_id INSERT'],
  'clients can name only the organization and the person, and edit nothing'
);

select is_definer('public', 'is_org_member', array['uuid'], 'is_org_member() is security definer');
select volatility_is(
  'public', 'is_org_member', array['uuid'], 'stable', 'is_org_member() is stable'
);
select is(
  (select proconfig from pg_catalog.pg_proc where oid = 'public.is_org_member(uuid)'::regprocedure),
  array['search_path=""'],
  'is_org_member() has a fixed, empty search_path'
);

-- People and organizations: Ana and Ann are in A, Bob is in B, Uma is in none ----------------------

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

-- Visitor ---------------------------------------------------------------------------------------

select tests.act_as_visitor();

select ok(not public.is_org_member(:org_a), 'is_org_member() is false for a visitor');
select throws_ok(
  'select * from public.memberships', '42501', null, 'visitor cannot read memberships'
);
select throws_ok(
  format('insert into public.memberships (organization_id, user_id) values (%L, %L)', :org_a, :uma),
  '42501', null, 'visitor cannot add a membership'
);
select throws_ok(
  'delete from public.memberships', '42501', null, 'visitor cannot remove memberships'
);

-- User ------------------------------------------------------------------------------------------

select tests.act_as(:uma);

select ok(not public.is_org_member(:org_a), 'is_org_member() is false for a user');
select is_empty('select * from public.memberships', 'user without memberships reads none');
select throws_ok(
  format('insert into public.memberships (organization_id, user_id) values (%L, %L)', :org_a, :uma),
  '42501', null, 'user cannot add themselves to an organization'
);
select is_empty(
  'delete from public.memberships returning user_id', 'user cannot remove any membership'
);

-- Member of A -----------------------------------------------------------------------------------

select tests.act_as(:ana);

select ok(public.is_org_member(:org_a), 'is_org_member() is true for a member of A toward A');
select ok(not public.is_org_member(:org_b), 'is_org_member() is false for a member of A toward B');
select ok(not public.is_org_member(null), 'is_org_member() is false for no organization');
select results_eq(
  'select organization_id, user_id from public.memberships order by user_id',
  format('values (%L::uuid, %L::uuid), (%L::uuid, %L::uuid)', :org_a, :ana, :org_a, :ann),
  'member of A reads the list of A, their own row included, and nothing of B'
);
select throws_ok(
  format('insert into public.memberships (organization_id, user_id) values (%L, %L)', :org_b, :ana),
  '42501', null, 'member of A cannot add themselves to B'
);
select throws_ok(
  format('insert into public.memberships (organization_id, user_id) values (%L, %L)', :org_a, :uma),
  '42501', null, 'member of A cannot add someone else to A'
);
select throws_ok(
  format('update public.memberships set organization_id = %L where user_id = %L', :org_b, :ana),
  '42501', null, 'member of A cannot move their membership to B'
);
select is_empty(
  'delete from public.memberships returning user_id',
  'member of A cannot remove any membership, their own included'
);

-- Member of B -----------------------------------------------------------------------------------

select tests.act_as(:bob);

select ok(public.is_org_member(:org_b), 'is_org_member() is true for a member of B toward B');
select ok(not public.is_org_member(:org_a), 'is_org_member() is false for a member of B toward A');
select results_eq(
  'select organization_id, user_id from public.memberships',
  format('values (%L::uuid, %L::uuid)', :org_b, :bob),
  'member of B reads the list of B and nothing of A'
);
select throws_ok(
  format('insert into public.memberships (organization_id, user_id) values (%L, %L)', :org_a, :bob),
  '42501', null, 'member of B cannot add themselves to A'
);
select is_empty(
  format('delete from public.memberships where organization_id = %L returning user_id', :org_a),
  'member of B cannot remove members of A'
);

-- Admin -----------------------------------------------------------------------------------------

select tests.act_as(:root);

select ok(
  not public.is_org_member(:org_a), 'is_org_member() is false for an admin without a membership'
);
select is(
  (select count(*) from public.memberships where organization_id in (:org_a, :org_b)),
  3::bigint, 'admin reads every membership'
);
select results_eq(
  format(
    'insert into public.memberships (organization_id, user_id) values (%L, %L) returning added_by',
    :org_b, :ana
  ),
  array[:root::uuid],
  'admin can add a membership, and it records who added it'
);
select throws_ok(
  format(
    'insert into public.memberships (organization_id, user_id, added_by) values (%L, %L, %L)',
    :org_b, :uma, :bob
  ),
  '42501', null, 'admin cannot record someone else as the one who added it'
);
select throws_ok(
  format('insert into public.memberships (organization_id, user_id) values (%L, %L)', :org_b, :ana),
  '23505', null, 'the same membership cannot be added twice'
);
select throws_ok(
  format('update public.memberships set user_id = %L where user_id = %L', :uma, :ana),
  '42501', null, 'admin cannot edit a membership'
);

-- Adding and removing takes effect for the person at once -------------------------------------------

select tests.act_as(:ana);

select ok(
  public.is_org_member(:org_a) and public.is_org_member(:org_b),
  'a person can belong to two organizations'
);
select is(
  (select count(*) from public.memberships), 4::bigint, 'a member of A and B reads both lists'
);

select tests.act_as(:root);

select results_eq(
  format(
    'delete from public.memberships where organization_id = %L and user_id = %L returning user_id',
    :org_b, :ana
  ),
  array[:ana::uuid],
  'admin can remove a membership'
);

select tests.act_as(:ana);

select ok(not public.is_org_member(:org_b), 'a removed member is no longer a member');
select is_empty(
  format('select * from public.memberships where organization_id = %L', :org_b),
  'a removed member no longer reads the list'
);

-- What was really stored, and what happens when accounts go -----------------------------------------

select tests.act_as_owner();

select results_eq(
  format(
    'select organization_id, user_id from public.memberships
     where organization_id in (%L, %L) order by user_id',
    :org_a, :org_b
  ),
  format(
    'values (%L::uuid, %L::uuid), (%L::uuid, %L::uuid), (%L::uuid, %L::uuid)',
    :org_a, :ana, :org_b, :bob, :org_a, :ann
  ),
  'memberships are untouched by the denied attempts'
);

update public.memberships set added_by = :root where user_id = :bob;
delete from auth.users where id in (:root, :ann);

select results_eq(
  format('select added_by from public.memberships where user_id = %L', :bob),
  array[null::uuid],
  'a membership outlives the admin who added it'
);
select is_empty(
  format('select * from public.memberships where user_id = %L', :ann),
  'deleting a person deletes their memberships'
);

select * from finish();

rollback;
