-- Badges: earned automatically from verified attendance, never written by clients.
-- PLAN.md sections 4 (data model) and 6 (matrix rows 21, 22 and 23).

-- Tables ----------------------------------------------------------------------------------------

-- The catalogue. A badge is earned when its rule, applied with its threshold, holds for a person.
-- rule_type is free text on purpose: a new kind of badge needs no table change (see
-- award_badges() below).
create table public.badges (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  name text not null,
  description text not null,
  rule_type text not null,
  threshold integer not null,
  sort_order integer not null default 0,
  constraint badges_slug_key unique (slug),
  constraint badges_slug_length check (char_length(slug) between 2 and 40),
  constraint badges_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint badges_name_length check (char_length(name) between 2 and 40),
  constraint badges_name_format check (name = btrim(name) and name !~ '[[:cntrl:]]'),
  constraint badges_description_length check (char_length(description) between 2 and 200),
  constraint badges_rule_type_format check (rule_type ~ '^[a-z]+(_[a-z]+)*$'),
  constraint badges_threshold_positive check (threshold > 0)
);

-- Who holds which badge. Only award_badges() writes here.
create table public.user_badges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  badge_id uuid not null references public.badges (id) on delete cascade,
  awarded_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

-- The primary key covers lookups by person; this covers the foreign key to badges.
create index user_badges_badge_id_idx on public.user_badges (badge_id);

alter table public.badges enable row level security;
alter table public.user_badges enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing, then grant only reads. Neither table is written through the API: the
-- catalogue changes by migration, and holdings follow from verified attendance (matrix row 23).

revoke all on table public.badges from public, anon, authenticated;
revoke all on table public.user_badges from public, anon, authenticated;

grant select on table public.badges to anon, authenticated;
grant select on table public.user_badges to authenticated;

-- Policies --------------------------------------------------------------------------------------

create policy "badges: everyone reads"
  on public.badges
  for select
  to anon, authenticated
  using (true);

-- Another person's badges are private (matrix row 21) until T54 lets people show them.
create policy "user_badges: read own rows, admin reads all"
  on public.user_badges
  for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Awarding --------------------------------------------------------------------------------------

-- Makes the person's badges exactly the ones whose rule holds for them now: adds the newly earned,
-- removes the ones no longer earned (an undone verification), keeps the rest with their date.
-- Does nothing for a person whose profile is gone, so deleting an account is never blocked.
--
-- Adding a kind of badge, with no table change:
--   1. In a new migration, `create or replace` this function with one more `when` branch below,
--      setting `earned` from the person's data and `badge.threshold`.
--   2. In the same migration, insert the badges that use the new rule_type.
--   3. If the rule reads a table other than attendance_verifications, add a trigger on that table
--      that calls award_badges() for the person concerned.
--   4. Award existing holders once: `select public.award_badges(id) from public.profiles;`.
-- A badge whose rule_type has no branch makes this function raise, so a missing branch fails
-- loudly in the tests instead of silently awarding nothing.
create function public.award_badges(user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  badge record;
  earned boolean;
  verified_count bigint;
begin
  -- One award at a time per person: simultaneous verifications for the same person wait here,
  -- then each counts what the other committed. No key update leaves inserts that only reference
  -- the profile (RSVPs, verifications) free to run.
  perform 1
  from public.profiles as profile
  where profile.id = award_badges.user_id
  for no key update;

  if not found then
    return;
  end if;

  select count(*)
  into verified_count
  from public.attendance_verifications as verification
  where verification.user_id = award_badges.user_id;

  for badge in
    select id, slug, rule_type, threshold from public.badges
  loop
    case badge.rule_type
      -- Attended events a host or the admin confirmed, at least `threshold` of them.
      when 'verified_count' then
        earned := verified_count >= badge.threshold;
      else
        raise exception 'Badge "%" has rule type "%", which award_badges() does not know.',
          badge.slug, badge.rule_type
          using hint = 'Add a branch for it in public.award_badges().';
    end case;

    if earned then
      insert into public.user_badges (user_id, badge_id)
      values (award_badges.user_id, badge.id)
      on conflict do nothing;
    else
      delete from public.user_badges as held
      where held.user_id = award_badges.user_id
        and held.badge_id = badge.id;
    end if;
  end loop;
end;
$$;

-- Clients never award badges. The database owner may, to award existing holders (step 4 above).
revoke all on function public.award_badges(uuid) from public, anon, authenticated, service_role;

-- After a verification is made or undone, the person's badges follow. Security definer, because
-- the host or admin who verifies may neither call award_badges() nor write user_badges.
create function public.award_badges_on_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.award_badges(old.user_id);
  end if;

  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.user_id <> old.user_id) then
    perform public.award_badges(new.user_id);
  end if;

  return null;
end;
$$;

-- Trigger functions are never called directly.
revoke all on function public.award_badges_on_verification()
  from public, anon, authenticated, service_role;

-- Clients cannot update verifications; the update case keeps the rule true for the owner too.
create trigger attendance_verifications_award_badges
  after insert or delete or update of user_id on public.attendance_verifications
  for each row
  execute function public.award_badges_on_verification();

-- Data every environment needs ------------------------------------------------------------------

insert into public.badges (slug, name, description, rule_type, threshold, sort_order) values
  ('attended-1', 'First event', 'A host checked you in at your first event.', 'verified_count', 1, 10),
  ('attended-5', '5 events', 'A host checked you in at 5 events.', 'verified_count', 5, 20),
  ('attended-10', '10 events', 'A host checked you in at 10 events.', 'verified_count', 10, 30),
  ('attended-25', '25 events', 'A host checked you in at 25 events.', 'verified_count', 25, 40),
  ('attended-50', '50 events', 'A host checked you in at 50 events.', 'verified_count', 50, 50);
