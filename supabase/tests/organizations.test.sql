-- Organizations and categories: everyone reads, only an admin writes.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set ana '''00000000-0000-0000-0000-0000000000a2'''
\set bob '''00000000-0000-0000-0000-0000000000a3'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set org_b '''00000000-0000-0000-0000-0000000000f2'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select table_privs_are(
  'public', 'organizations', 'anon', array['SELECT'], 'anon can only read organizations'
);
select table_privs_are(
  'public', 'organizations', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole organizations table'
);
select table_privs_are(
  'public', 'categories', 'anon', array['SELECT'], 'anon can only read categories'
);
select table_privs_are(
  'public', 'categories', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated has only SELECT and DELETE on the whole categories table'
);

select results_eq(
  $$
    select r.rolname || ' ' || c.relname || '.' || a.attname || ' ' || p.priv collate "C" as line
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid in ('public.organizations'::regclass, 'public.categories'::regclass)
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  $$
    select 'authenticated ' || col || ' ' || priv collate "C" as line
    from unnest(array[
      'organizations.name', 'organizations.label', 'organizations.color_key',
      'organizations.is_archived', 'categories.slug', 'categories.name', 'categories.sort_order'
    ]) as col
    cross join unnest(array['INSERT', 'UPDATE']) as priv
    order by line
  $$,
  'client roles can write only the content columns'
);

select results_eq(
  'select slug, name from public.categories order by sort_order',
  $$
    values ('social', 'Social'), ('academic', 'Academic'), ('wellness', 'Wellness'),
      ('faith', 'Faith'), ('service', 'Service'), ('sports', 'Sports'), ('other', 'Other')
  $$,
  'the migration inserts the seven categories in order'
);

-- People and organizations ----------------------------------------------------------------------

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:ana, 'ana@example.test', '{"name": "Ana Member"}');
select tests.create_user(:bob, 'bob@example.test', '{"name": "Bob Member"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key) values
  (:org_a, 'Test Org A', 'A event', 'teal'),
  (:org_b, 'Test Org B', 'B event', 'slate');
insert into public.memberships (organization_id, user_id) values (:org_a, :ana), (:org_b, :bob);

-- Constraints (checked as the owner, so no policy hides them) --------------------------------------

select lives_ok(
  format(
    'insert into public.organizations (name, label, color_key) values (%L, %L, %L)',
    'Color ' || key, 'Color event', key
  ),
  'color_key accepts ' || key
)
from unnest(
  array['teal', 'green', 'purple', 'magenta', 'orange', 'olive', 'brown', 'slate']
) as key;

select throws_ok(
  format(
    'insert into public.organizations (name, label, color_key) values (%L, %L, %L)',
    bad.name, bad.label, bad.color_key
  ),
  '23514', null, 'organization rejected: ' || bad.why
)
from (
  values
    ('Bad Org', 'Bad event', 'blue', 'reserved color_key'),
    ('Bad Org', 'Bad event', '#0b6b6b', 'hex color_key'),
    ('Bad Org', 'Bad event', 'Teal', 'color_key in the wrong case'),
    ('Bad Org', 'B', 'teal', '1-character label'),
    ('Bad Org', repeat('b', 25), 'teal', '25-character label'),
    ('Bad Org', ' Bad event', 'teal', 'label with a leading space'),
    ('Bad Org', E'Bad\nevent', 'teal', 'label with a line break'),
    ('B', 'Bad event', 'teal', '1-character name'),
    (repeat('b', 81), 'Bad event', 'teal', '81-character name'),
    ('Bad Org ', 'Bad event', 'teal', 'name with a trailing space'),
    (E'Bad\tOrg', 'Bad event', 'teal', 'name with a tab')
) as bad (name, label, color_key, why);

select lives_ok(
  format(
    'insert into public.organizations (name, label, color_key) values (%L, %L, %L)',
    'Label of ' || size, repeat('b', size), 'teal'
  ),
  size || '-character label is accepted'
)
from unnest(array[2, 24]) as size;

select throws_ok(
  $$
    insert into public.organizations (name, label, color_key)
    values ('Test Org A', 'Twin event', 'teal')
  $$,
  '23505', null, 'a duplicate organization name is rejected'
);
select throws_ok(
  $$ insert into public.categories (slug, name) values ('social', 'Twin') $$,
  '23505', null, 'a duplicate category slug is rejected'
);
select throws_ok(
  $$ insert into public.categories (slug, name) values ('Not A Slug', 'Bad') $$,
  '23514', null, 'a malformed category slug is rejected'
);
select throws_ok(
  $$ insert into public.categories (slug, name) values ('bad', 'B') $$,
  '23514', null, 'a 1-character category name is rejected'
);

-- Visitor ---------------------------------------------------------------------------------------

select tests.act_as_visitor();

select is(
  (select count(*) from public.organizations where id in (:org_a, :org_b)),
  2::bigint, 'visitor reads organizations'
);
select is((select count(*) from public.categories), 7::bigint, 'visitor reads categories');

select throws_ok(
  $$ insert into public.organizations (name, label, color_key) values ('New', 'New', 'teal') $$,
  '42501', null, 'visitor cannot insert an organization'
);
select throws_ok(
  $$ update public.organizations set label = 'Hacked' $$,
  '42501', null, 'visitor cannot update organizations'
);
select throws_ok(
  'delete from public.organizations', '42501', null, 'visitor cannot delete organizations'
);
select throws_ok(
  $$ insert into public.categories (slug, name) values ('new', 'New') $$,
  '42501', null, 'visitor cannot insert a category'
);
select throws_ok(
  $$ update public.categories set name = 'Hacked' $$,
  '42501', null, 'visitor cannot update categories'
);
select throws_ok(
  'delete from public.categories', '42501', null, 'visitor cannot delete categories'
);

-- User, member of A, member of B: the same answers, also toward their own organization ------------

select tests.act_as_owner();

create function tests.check_non_admin(who text, person uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);

  return next is(
    (select count(*) from public.organizations where name in ('Test Org A', 'Test Org B')),
    2::bigint, who || ' reads organizations'
  );
  return next is(
    (select count(*) from public.categories), 7::bigint, who || ' reads categories'
  );
  return next throws_ok(
    $q$ insert into public.organizations (name, label, color_key) values ('New', 'New', 'teal') $q$,
    '42501', null, who || ' cannot insert an organization'
  );
  return next is_empty(
    $q$ update public.organizations set label = 'Hacked' returning id $q$,
    who || ' cannot update any organization'
  );
  return next is_empty(
    $q$ update public.organizations set is_archived = true returning id $q$,
    who || ' cannot archive any organization'
  );
  return next is_empty(
    'delete from public.organizations returning id', who || ' cannot delete any organization'
  );
  return next throws_ok(
    $q$ insert into public.categories (slug, name) values ('new', 'New') $q$,
    '42501', null, who || ' cannot insert a category'
  );
  return next is_empty(
    $q$ update public.categories set name = 'Hacked' returning id $q$,
    who || ' cannot update any category'
  );
  return next is_empty(
    'delete from public.categories returning id', who || ' cannot delete any category'
  );

  perform tests.act_as_owner();
end;
$$;

select * from tests.check_non_admin('user', :uma);
select * from tests.check_non_admin('member of A', :ana);
select * from tests.check_non_admin('member of B', :bob);

-- Admin -----------------------------------------------------------------------------------------

select tests.act_as(:root);

select is(
  (select count(*) from public.organizations where id in (:org_a, :org_b)),
  2::bigint, 'admin reads organizations'
);
select isnt_empty(
  $$
    insert into public.organizations (name, label, color_key)
    values ('Test Org C', 'C event', 'olive')
    returning id
  $$,
  'admin can insert an organization'
);
select results_eq(
  $$
    update public.organizations set name = 'Test Org D', label = 'D event', color_key = 'brown'
    where name = 'Test Org C'
    returning name, label, color_key
  $$,
  $$ values ('Test Org D', 'D event', 'brown') $$,
  'admin can edit an organization'
);
select results_eq(
  format(
    'update public.organizations set is_archived = true where id = %L returning is_archived', :org_a
  ),
  array[true], 'admin can archive an organization'
);
select results_eq(
  format(
    'update public.organizations set is_archived = false where id = %L returning is_archived', :org_a
  ),
  array[false], 'admin can unarchive an organization'
);
select throws_ok(
  format('update public.organizations set color_key = %L where id = %L', 'blue', :org_a),
  '23514', null, 'admin cannot set an invalid color_key'
);
select throws_ok(
  format('update public.organizations set created_at = now() where id = %L', :org_a),
  '42501', null, 'admin cannot rewrite created_at'
);

select is((select count(*) from public.categories), 7::bigint, 'admin reads categories');
select isnt_empty(
  $$
    insert into public.categories (slug, name, sort_order) values ('arts', 'Arts', 80) returning id
  $$,
  'admin can insert a category'
);
select results_eq(
  $$ update public.categories set name = 'Fine arts' where slug = 'arts' returning name $$,
  array['Fine arts'], 'admin can update a category'
);
select isnt_empty(
  $$ delete from public.categories where slug = 'arts' returning id $$,
  'admin can delete a category'
);

-- What was really stored after every attempt -------------------------------------------------------

select tests.act_as_owner();

select results_eq(
  $$
    select name, label, color_key, is_archived
    from public.organizations
    where name in ('Test Org A', 'Test Org B')
    order by name
  $$,
  $$
    values ('Test Org A', 'A event', 'teal', false), ('Test Org B', 'B event', 'slate', false)
  $$,
  'both organizations are untouched by the denied attempts'
);

-- Admin deletes an organization -------------------------------------------------------------------

select tests.act_as(:root);

select results_eq(
  format('delete from public.organizations where id = %L returning id', :org_a),
  array[:org_a::uuid],
  'admin can delete an organization, even one with members'
);

select tests.act_as_owner();

select is_empty(
  format('select * from public.memberships where organization_id = %L', :org_a),
  'deleting an organization deletes its memberships'
);
select is(
  (select count(*) from public.memberships where organization_id = :org_b),
  1::bigint, 'memberships of other organizations stay'
);
select is(
  (select count(*) from public.profiles where id = :ana),
  1::bigint, 'the people who were members stay'
);

select * from finish();

rollback;
