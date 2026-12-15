-- Local development data only. Invented people and organizations only: this repository is public.
-- Nobody here has a password. To see the data as one of them, impersonate the user in Studio.

-- People. The sign-up trigger creates their profiles. The empty strings are what Auth itself
-- stores; it cannot read these columns back when they are null.
insert into auth.users (
  instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', person.id, 'authenticated', 'authenticated',
  person.email, now(), '{"provider": "google", "providers": ["google"]}',
  jsonb_build_object('full_name', person.full_name), now(), now(), '', '', '', ''
from (
  values
    ('10000000-0000-4000-8000-000000000001'::uuid, 'avery.admin@example.com', 'Avery Admin'),
    ('10000000-0000-4000-8000-000000000002'::uuid, 'harper.hall@example.com', 'Harper Hall'),
    ('10000000-0000-4000-8000-000000000003'::uuid, 'quinn.quad@example.com', 'Quinn Quad'),
    ('10000000-0000-4000-8000-000000000004'::uuid, 'jules.both@example.com', 'Jules Both'),
    ('10000000-0000-4000-8000-000000000005'::uuid, 'sam.student@example.com', 'Sam Student')
) as person (id, email, full_name);

update public.profiles
set role = 'admin'
where id = '10000000-0000-4000-8000-000000000001';

insert into public.organizations (id, name, label, color_key) values
  ('20000000-0000-4000-8000-000000000001', 'Sample Hall Council', 'Hall event', 'teal'),
  ('20000000-0000-4000-8000-000000000002', 'Sample Outdoor Club', 'Outdoor event', 'orange');

-- Harper is in the first, Quinn in the second, Jules in both. Sam has none. Avery added them all.
insert into public.memberships (organization_id, user_id, added_by)
select member.organization_id, member.user_id, '10000000-0000-4000-8000-000000000001'
from (
  values
    ('20000000-0000-4000-8000-000000000001'::uuid, '10000000-0000-4000-8000-000000000002'::uuid),
    ('20000000-0000-4000-8000-000000000002'::uuid, '10000000-0000-4000-8000-000000000003'::uuid),
    ('20000000-0000-4000-8000-000000000001'::uuid, '10000000-0000-4000-8000-000000000004'::uuid),
    ('20000000-0000-4000-8000-000000000002'::uuid, '10000000-0000-4000-8000-000000000004'::uuid)
) as member (organization_id, user_id);
