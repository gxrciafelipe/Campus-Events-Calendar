-- Other people's profiles: any signed-in user reads one person's display name by id, plus that
-- person's attended events and badges once they choose to show them (Q15).
-- PLAN.md sections 4 (profiles) and 6 (matrix rows 20, 21 and 29).
--
-- No table becomes readable to other users. profiles, rsvps, attendance_verifications and
-- user_badges keep their policies; the three functions below return only the columns a profile
-- page shows, for one person at a time, so no email, RSVP or list of users is ever exposed.

-- The setting ------------------------------------------------------------------------------------

-- Off until the person turns it on. Covers attended events and badges together.
alter table public.profiles
  add column show_attended boolean not null default false;

-- The existing update policy keeps it to the person's own row (matrix row 20).
grant update (show_attended) on table public.profiles to authenticated;

-- Read functions ----------------------------------------------------------------------------------
-- Security definer, because profiles, attendance_verifications and user_badges show each person
-- only their own rows. Each answers only with a session: visitors are refused by the grant and,
-- should the grant ever change, get no rows. The parameter is written with the function's name
-- because the tables have columns called the same, and the column would win.

-- One person's public face: the display name and whether they show their attended events.
-- No row for an unknown id.
create function public.person_profile(person_id uuid)
returns table (id uuid, display_name text, show_attended boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select profile.id, profile.display_name, profile.show_attended
  from public.profiles as profile
  where profile.id = person_profile.person_id
    and (select auth.uid()) is not null;
$$;

-- The events a host checked the person in to, newest first, only while they show them. Drafts are
-- left out, so a title nobody outside the organization can see never comes out here.
create function public.person_attended_events(person_id uuid)
returns table (event_id uuid, title text, starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select event.id, event.title, event.starts_at, event.ends_at
  from public.attendance_verifications as verification
  join public.profiles as profile on profile.id = verification.user_id
  join public.events as event on event.id = verification.event_id
  where verification.user_id = person_attended_events.person_id
    and profile.show_attended
    and event.status in ('published', 'cancelled')
    and (select auth.uid()) is not null
  order by event.starts_at desc, event.id;
$$;

-- The badges the person holds, lowest first, only while they show their attended events.
create function public.person_badges(person_id uuid)
returns table (badge_id uuid, name text, threshold integer, awarded_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select badge.id, badge.name, badge.threshold, held.awarded_at
  from public.user_badges as held
  join public.profiles as profile on profile.id = held.user_id
  join public.badges as badge on badge.id = held.badge_id
  where held.user_id = person_badges.person_id
    and profile.show_attended
    and (select auth.uid()) is not null
  order by badge.sort_order, badge.threshold;
$$;

revoke all on function public.person_profile(uuid) from public, anon, service_role;
revoke all on function public.person_attended_events(uuid) from public, anon, service_role;
revoke all on function public.person_badges(uuid) from public, anon, service_role;
grant execute on function public.person_profile(uuid) to authenticated;
grant execute on function public.person_attended_events(uuid) to authenticated;
grant execute on function public.person_badges(uuid) to authenticated;
