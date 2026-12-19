-- Instagram posts: everyone reads the list; only the admin adds, reorders and removes posts, and
-- only canonical post and reel addresses are accepted.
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

select col_is_pk('public', 'instagram_posts', 'id', 'a post has its own id');
select ok(
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.instagram_posts'::regclass),
  'RLS is on'
);
select table_privs_are(
  'public', 'instagram_posts', 'anon', array['SELECT'], 'anon can only read'
);
select table_privs_are(
  'public', 'instagram_posts', 'authenticated', array['SELECT', 'DELETE'],
  'authenticated can read and delete, and writes only named columns'
);
select results_eq(
  $$
    select r.rolname || ' ' || a.attname::text collate "default" || ' ' || p.priv as line
    from pg_catalog.pg_attribute a
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    cross join (values ('INSERT'), ('UPDATE')) as p (priv)
    where a.attrelid = 'public.instagram_posts'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, p.priv)
    order by line
  $$,
  array[
    'authenticated sort_order INSERT',
    'authenticated sort_order UPDATE',
    'authenticated url INSERT'
  ],
  'clients name the address and the place; afterwards only the place can change'
);

-- People ------------------------------------------------------------------------------------------
-- Ana is in A, Bob in B, Uma in none.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:ana, 'ana@example.test', '{"name": "Ana Member"}');
select tests.create_user(:bob, 'bob@example.test', '{"name": "Bob Member"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');
insert into public.organizations (id, name, label, color_key) values
  (:org_a, 'Test Org A', 'A event', 'teal'),
  (:org_b, 'Test Org B', 'B event', 'slate');
insert into public.memberships (organization_id, user_id) values (:org_a, :ana), (:org_b, :bob);

create function tests.add_post(address text, place integer default 0)
returns text
language sql
as $$
  select format('insert into public.instagram_posts (url, sort_order) values (%L, %s)', address, place);
$$;

-- Admin: adding ------------------------------------------------------------------------------------

select tests.act_as(:root);

select lives_ok(
  tests.add_post('https://www.instagram.com/p/Abc123_-x/', 2), 'admin can add a post'
);
select lives_ok(
  tests.add_post('https://www.instagram.com/reel/Reel456/', 1), 'admin can add a reel'
);
select throws_ok(
  tests.add_post('https://www.instagram.com/p/Abc123_-x/'), '23505', null,
  'the same post cannot be added twice'
);
select throws_ok(
  tests.add_post(url), '23514', null, 'an address is refused when ' || what
)
from (
  values
    ('http://www.instagram.com/p/Abc123/', 'it is not https'),
    ('https://instagram.com/p/Abc123/', 'it is not on www.instagram.com'),
    ('https://www.instagram.com/p/Abc123', 'it has no trailing slash'),
    ('https://www.instagram.com/p/Abc123/?igsh=x', 'it has a query'),
    ('https://www.instagram.com/stories/someone/123/', 'it is a story'),
    ('https://www.instagram.com/someone/', 'it is an account'),
    ('https://www.instagram.com/p//', 'it has no code'),
    ('https://www.instagram.com.evil.test/p/Abc123/', 'it is on another host'),
    ('https://evil.test/https://www.instagram.com/p/Abc123/', 'it hides in another address')
) as refused (url, what);
select throws_ok(
  tests.add_post('https://www.instagram.com/p/Neg/', -1), '23514', null,
  'a negative place is refused'
);
select throws_ok(
  format(
    'insert into public.instagram_posts (url, added_by) values (%L, %L)',
    'https://www.instagram.com/p/Other/', :uma
  ),
  '42501', null, 'admin cannot add a post in someone else''s name'
);
select throws_ok(
  format(
    'insert into public.instagram_posts (url, created_at) values (%L, %L)',
    'https://www.instagram.com/p/Dated/', '2000-01-01'
  ),
  '42501', null, 'admin cannot choose when a post was added'
);

select tests.act_as_owner();
select results_eq(
  $$ select added_by, created_at = now() from public.instagram_posts where sort_order = 2 $$,
  format('values (%L::uuid, true)', :root),
  'the database fills who added the post and when'
);

-- Admin: reordering and removing -----------------------------------------------------------------

select tests.act_as(:root);
select isnt_empty(
  $$ update public.instagram_posts set sort_order = 5 where sort_order = 2 returning id $$,
  'admin can move a post'
);
select throws_ok(
  $$ update public.instagram_posts set url = 'https://www.instagram.com/p/Changed/' $$,
  '42501', null, 'not even the admin can change an address'
);
select isnt_empty(
  $$ delete from public.instagram_posts where sort_order = 5 returning id $$,
  'admin can remove a post'
);
select is((select count(*) from public.instagram_posts), 1::bigint, 'one post is left');

-- Everyone else ------------------------------------------------------------------------------------

select tests.act_as_owner();

create function tests.check_read_only(who text, person uuid)
returns setof text
language plpgsql
as $$
begin
  perform tests.act_as(person);
  return next is(
    (select count(*) from public.instagram_posts), 1::bigint, who || ' can read the list'
  );
  return next throws_ok(
    tests.add_post('https://www.instagram.com/p/Mine1/'), '42501', null, who || ' cannot add a post'
  );
  return next is_empty(
    'update public.instagram_posts set sort_order = 9 returning id',
    who || ' cannot move a post'
  );
  return next is_empty(
    'delete from public.instagram_posts returning id', who || ' cannot remove a post'
  );
  perform tests.act_as_owner();
end;
$$;

select * from tests.check_read_only('user', :uma);
select * from tests.check_read_only('member of A', :ana);
select * from tests.check_read_only('member of B', :bob);

select tests.act_as_visitor();
select is((select count(*) from public.instagram_posts), 1::bigint, 'visitor can read the list');
select throws_ok(
  tests.add_post('https://www.instagram.com/p/Mine1/'), '42501', null, 'visitor cannot add a post'
);
select throws_ok(
  'update public.instagram_posts set sort_order = 9', '42501', null, 'visitor cannot move a post'
);
select throws_ok(
  'delete from public.instagram_posts', '42501', null, 'visitor cannot remove a post'
);

-- When the admin's account goes --------------------------------------------------------------------

select tests.act_as_owner();
update public.profiles set role = 'user' where id = :root;
delete from auth.users where id = :root;
select results_eq(
  'select added_by from public.instagram_posts',
  'select null::uuid',
  'a post stays, without an adder, when the admin''s account is deleted'
);

select * from finish();

rollback;
