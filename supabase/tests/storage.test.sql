-- Flyers bucket: public files, written and listed only by the organization in the path and admins.
begin;

\set with_fixtures 1
\ir fixtures.sql

\set uma '''00000000-0000-0000-0000-0000000000a1'''
\set ana '''00000000-0000-0000-0000-0000000000a2'''
\set bob '''00000000-0000-0000-0000-0000000000a3'''
\set root '''00000000-0000-0000-0000-0000000000a4'''
\set org_a '''00000000-0000-0000-0000-0000000000f1'''
\set org_b '''00000000-0000-0000-0000-0000000000f2'''
\set a_dir '''00000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000e1/'''
\set b_dir '''00000000-0000-0000-0000-0000000000f2/00000000-0000-0000-0000-0000000000e2/'''

select no_plan();

-- Structure -------------------------------------------------------------------------------------

select results_eq(
  $$
    select public, file_size_limit, allowed_mime_types
    from storage.buckets where id = 'flyers'
  $$,
  $$ values (true, 1048576::bigint, array['image/webp', 'image/jpeg', 'image/png']) $$,
  'the bucket is public, takes 1 MB at most and only WebP, JPEG and PNG'
);
select ok(
  (select relrowsecurity from pg_catalog.pg_class where oid = 'storage.objects'::regclass),
  'RLS is on'
);
select function_privs_are(
  'public', 'flyer_organization_id', array['text'], 'anon', '{}'::text[],
  'anon cannot call flyer_organization_id()'
);

-- Reading the organization from a path
select is(
  public.flyer_organization_id(path), expected::uuid, 'flyer_organization_id(): ' || description
)
from (
  values
    (:a_dir || 'x.webp', :org_a, 'first folder of a full path'),
    ('misc/' || :a_dir || 'x.webp', null, 'an id further down does not count'),
    (:org_a, null, 'an id that is the file name does not count'),
    ('not-an-id/x.webp', null, 'a folder that is not an id'),
    ('00000000-0000-0000-0000-0000000000F1/x.webp', null, 'an id in capitals'),
    ('/' || :a_dir || 'x.webp', null, 'a leading slash'),
    ('', null, 'an empty path'),
    (null, null, 'no path')
) as example (path, expected, description);

-- People, organizations and files ---------------------------------------------------------------
-- Ana is in A, Bob is in B, Uma is in none.

select tests.create_user(:uma, 'uma@example.test', '{"name": "Uma User"}');
select tests.create_user(:ana, 'ana@example.test', '{"name": "Ana Member"}');
select tests.create_user(:bob, 'bob@example.test', '{"name": "Bob Member"}');
select tests.create_admin(:root, 'root@example.test', '{"name": "Root Admin"}');

insert into public.organizations (id, name, label, color_key) values
  (:org_a, 'Test Org A', 'A event', 'teal'),
  (:org_b, 'Test Org B', 'B event', 'slate');
insert into public.memberships (organization_id, user_id) values (:org_a, :ana), (:org_b, :bob);

insert into storage.buckets (id, name) values ('test-other', 'test-other');
insert into storage.objects (bucket_id, name) values
  ('flyers', :a_dir || 'one.webp'),
  ('flyers', :a_dir || 'two.webp'),
  ('flyers', :b_dir || 'one.webp'),
  ('flyers', 'not-an-id/one.webp'),
  ('test-other', :a_dir || 'other.webp');

-- Storage blocks deletes by plain SQL. Its API turns this setting on, and so do these tests.
select set_config('storage.allow_delete_query', 'true', true);

create function tests.upload(path text, bucket text default 'flyers')
returns text
language sql
as $$
  select format('insert into storage.objects (bucket_id, name) values (%L, %L)', bucket, path);
$$;
create function tests.move(path text, new_path text, new_bucket text default 'flyers')
returns text
language sql
as $$
  select format(
    'update storage.objects set name = %L, bucket_id = %L
     where bucket_id = ''flyers'' and name = %L returning name',
    new_path, new_bucket, path
  );
$$;
create function tests.remove(path text, bucket text default 'flyers')
returns text
language sql
as $$
  select format(
    'delete from storage.objects where bucket_id = %L and name = %L returning name', bucket, path
  );
$$;
-- Every file the current person can list, among the ones this test made.
create function tests.list()
returns text
language sql
as $$
  select $q$
    select name from storage.objects
    where bucket_id = 'test-other'
      or name like '00000000-0000-0000-0000-0000000000f_/%'
      or name like 'not-an-id/%'
    order by name collate "C"
  $q$;
$$;

-- Visitor ---------------------------------------------------------------------------------------

select tests.act_as_visitor();

select is_empty(tests.list(), 'visitor lists nothing');
select throws_ok(
  tests.upload(:a_dir || 'visitor.webp'), '42501', null, 'visitor cannot insert under A'
);
select throws_ok(
  tests.upload('visitor.webp'), '42501', null, 'visitor cannot insert outside a folder'
);
select is_empty(
  tests.move(:a_dir || 'one.webp', :a_dir || 'moved.webp'), 'visitor cannot update a file'
);
select is_empty(tests.remove(:a_dir || 'one.webp'), 'visitor cannot delete a file');

-- Plain user ------------------------------------------------------------------------------------

select tests.act_as(:uma);

select is_empty(tests.list(), 'user lists nothing');
select throws_ok(
  tests.upload(:a_dir || 'user.webp'), '42501', null, 'user cannot insert under A'
);
select throws_ok(
  tests.upload(:b_dir || 'user.webp'), '42501', null, 'user cannot insert under B'
);
select throws_ok(
  tests.upload(:uma || '/user.webp'), '42501', null, 'user cannot insert under their own id'
);
select throws_ok(
  tests.upload('user.webp'), '42501', null, 'user cannot insert outside a folder'
);
select is_empty(
  tests.move(:a_dir || 'one.webp', :a_dir || 'moved.webp'), 'user cannot update a file'
);
select is_empty(tests.remove(:a_dir || 'one.webp'), 'user cannot delete a file');

-- Member of B, toward A -------------------------------------------------------------------------

select tests.act_as(:bob);

select results_eq(
  tests.list(), array[:b_dir || 'one.webp'], 'member of B lists only B''s files'
);
select throws_ok(
  tests.upload(:a_dir || 'bob.webp'), '42501', null, 'member of B cannot insert under A'
);
select is_empty(
  tests.move(:a_dir || 'one.webp', :b_dir || 'taken.webp'), 'member of B cannot take A''s file'
);
select is_empty(tests.remove(:a_dir || 'one.webp'), 'member of B cannot delete A''s file');

-- Member of A -----------------------------------------------------------------------------------

select tests.act_as(:ana);

select results_eq(
  tests.list(), array[:a_dir || 'one.webp', :a_dir || 'two.webp'],
  'member of A lists A''s files only, and an oddly named file does not break the list'
);
select lives_ok(tests.upload(:a_dir || 'ana.webp'), 'member of A can insert under A');
select throws_ok(
  tests.upload(:b_dir || 'ana.webp'), '42501', null, 'member of A cannot insert under B'
);
select throws_ok(
  tests.upload('not-an-id/ana.webp'), '42501', null,
  'member of A cannot insert under a folder that is not an id'
);
select throws_ok(
  tests.upload(:org_a), '42501', null, 'member of A cannot insert outside a folder'
);
select throws_ok(
  tests.upload(:a_dir || 'ana.webp', 'test-other'), '42501', null,
  'member of A cannot insert into another bucket'
);
select results_eq(
  tests.move(:a_dir || 'ana.webp', :a_dir || 'ana-2.webp'), array[:a_dir || 'ana-2.webp'],
  'member of A can update A''s file'
);
select throws_ok(
  tests.move(:a_dir || 'one.webp', :b_dir || 'ana.webp'), '42501', null,
  'member of A cannot move a file into B'
);
select throws_ok(
  tests.move(:a_dir || 'one.webp', :a_dir || 'ana.webp', 'test-other'), '42501', null,
  'member of A cannot move a file into another bucket'
);
select is_empty(tests.remove(:b_dir || 'one.webp'), 'member of A cannot delete B''s file');
select is_empty(
  tests.remove(:a_dir || 'other.webp', 'test-other'),
  'member of A cannot delete from another bucket'
);
select results_eq(
  tests.remove(:a_dir || 'ana-2.webp'), array[:a_dir || 'ana-2.webp'],
  'member of A can delete A''s file'
);

-- A former member has no access left
select tests.act_as_owner();
delete from public.memberships where user_id = :ana;
select tests.act_as(:ana);

select is_empty(tests.list(), 'former member of A lists nothing');
select throws_ok(
  tests.upload(:a_dir || 'former.webp'), '42501', null, 'former member of A cannot insert under A'
);

-- Admin, with no membership ---------------------------------------------------------------------

select tests.act_as(:root);

select results_eq(
  tests.list(),
  array[
    :a_dir || 'one.webp', :a_dir || 'two.webp', :b_dir || 'one.webp', 'not-an-id/one.webp'
  ],
  'admin lists every flyer, untouched by the denied attempts, and no other bucket'
);
select lives_ok(tests.upload(:a_dir || 'root.webp'), 'admin can insert under A');
select lives_ok(tests.upload(:b_dir || 'root.webp'), 'admin can insert under B');
select lives_ok(tests.upload('anywhere/root.webp'), 'admin can insert under any folder');
select throws_ok(
  tests.upload(:a_dir || 'root.webp', 'test-other'), '42501', null,
  'admin cannot insert into another bucket'
);
select results_eq(
  tests.move(:a_dir || 'root.webp', :b_dir || 'root-2.webp'), array[:b_dir || 'root-2.webp'],
  'admin can move a file between organizations'
);
select results_eq(
  tests.remove(:a_dir || 'one.webp'), array[:a_dir || 'one.webp'], 'admin can delete A''s file'
);

-- Files outlive the organization, and the admin still has to be able to clean them up
select tests.act_as_owner();
delete from public.organizations where id = :org_a;
select tests.act_as(:root);

select results_eq(
  tests.remove(:a_dir || 'two.webp'), array[:a_dir || 'two.webp'],
  'admin can delete files left by a deleted organization'
);

select tests.act_as_owner();
select * from finish();
rollback;
