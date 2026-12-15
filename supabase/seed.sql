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

-- A month of events around the day the database is reset, in campus time. Days count from today.
-- Harper hosts for the first organization, Quinn for the second, Jules helps with some of both.
create temporary table sample_events as
select
  ('30000000-0000-4000-8000-' || lpad(sample.n::text, 12, '0'))::uuid as id,
  sample.*
from (
  values
    (1, 1, 'social', 'Board game night', 'First floor lounge', -12, time '19:00', interval '2 hours', 'published', false, 'Bring a favorite or learn a new one. Snacks at the door.'),
    (2, 2, 'sports', 'Beginner climbing session', 'Recreation center', -9, time '17:30', interval '90 minutes', 'published', false, 'Shoes and harnesses provided. No experience needed.'),
    (3, 1, 'academic', 'Quiet study hours', 'Second floor study room', -6, time '18:00', interval '3 hours', 'published', true, 'Phones away, lamps on. Come and go as you like.'),
    (4, 2, 'service', 'Creek cleanup', 'Meet at the north parking lot', -3, time '09:00', interval '3 hours', 'cancelled', false, 'Cancelled because of high water. A new date will follow.'),
    (5, 1, 'wellness', 'Tea and stretching', 'First floor lounge', 0, time '08:00', interval '45 minutes', 'published', false, 'An easy start to the day. Mats provided.'),
    (6, 2, 'social', 'Campfire and stories', 'Fire pit behind the chapel', 0, time '20:00', interval '2 hours', 'published', true, 'Dress warmly. We bring the marshmallows.'),
    (7, 1, 'social', 'Pancake supper', 'Hall kitchen', 2, time '18:00', interval '90 minutes', 'published', false, 'Gluten-free batter on request at the door.'),
    (8, 1, 'faith', 'Evening prayer and music', 'Chapel', 4, time '19:00', interval '1 hour', 'published', false, ''),
    (9, 2, 'sports', 'Sunrise trail run', 'Meet at the main gate', 4, time '06:30', interval '1 hour', 'published', false, 'Two groups: an easy 5 km and a faster 8 km.'),
    (10, 2, 'wellness', 'Nature journaling', 'Courtyard benches', 4, time '12:00', interval '1 hour', 'published', false, 'Paper and pencils provided.'),
    (11, 1, 'other', 'Bike repair clinic', 'Loading dock', 4, time '15:00', interval '2 hours', 'published', true, 'Pumps, patches and someone who knows how to use them.'),
    (12, 1, 'academic', 'Resume review drop-in', 'Library, room 12', 7, time '14:00', interval '2 hours', 'published', false, 'Print a copy if you can.'),
    (13, 2, 'social', 'Gear swap: trade, lend or give away jackets, boots, tents and anything else you no longer use', 'Student center lobby', 9, time '11:00', interval '4 hours', 'published', false, 'Leave things at the table from 10 AM. What is left goes to a local shelter.'),
    (14, 1, 'social', 'Late night movie', 'First floor lounge', 11, time '22:30', interval '3 hours', 'published', false, 'Vote for the movie at the door. Ends after midnight.'),
    (15, 2, 'service', 'Tree planting morning', 'Field east of the gym', 14, time '09:30', interval '3 hours', 'published', true, 'Gloves and shovels provided.'),
    (16, 1, 'wellness', 'Yoga in the lounge', 'First floor lounge', 16, time '17:00', interval '1 hour', 'cancelled', false, ''),
    (17, 2, 'sports', 'Overnight camping trip', 'Meet at the north parking lot', 18, time '16:00', interval '18 hours', 'published', true, 'Tents are shared. Bring a sleeping bag and a flashlight.'),
    (18, 1, 'social', 'Hall trivia tournament', 'Dining hall', 20, time '20:00', interval '2 hours', 'draft', false, 'Teams of four. Questions still being written.'),
    (19, 2, 'other', 'Stargazing on the hill', 'Hill behind the gym', 22, time '21:00', interval '2 hours', 'draft', false, '')
) as sample (
  n, organization, category, title, location, day, start_time, duration, status, jules_helps,
  description
);

-- As drafts first: an event needs a host before it can be published.
insert into public.events (
  id, organization_id, title, description, category_id, location, starts_at, ends_at, created_by
)
select
  sample.id,
  ('20000000-0000-4000-8000-00000000000' || sample.organization)::uuid,
  sample.title,
  sample.description,
  category.id,
  sample.location,
  slot.starts_at,
  slot.starts_at + sample.duration,
  ('10000000-0000-4000-8000-00000000000' || sample.organization + 1)::uuid
from sample_events as sample
join public.categories as category on category.slug = sample.category
cross join lateral (
  select
    ((now() at time zone 'America/Detroit')::date + sample.day + sample.start_time)
      at time zone 'America/Detroit' as starts_at
) as slot;

insert into public.event_hosts (event_id, user_id)
select id, ('10000000-0000-4000-8000-00000000000' || organization + 1)::uuid from sample_events
union all
select id, '10000000-0000-4000-8000-000000000004' from sample_events where jules_helps;

update public.events
set status = sample.status
from sample_events as sample
where sample.id = events.id
  and sample.status <> 'draft';

drop table sample_events;
