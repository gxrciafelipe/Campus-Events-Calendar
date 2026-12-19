-- Instagram posts: the admin pastes the addresses of public posts; everyone can read the list.
-- PLAN.md sections 4 (data model, later tables), 6 (matrix row 30) and 9 (Instagram feasibility).

create table public.instagram_posts (
  id uuid primary key default gen_random_uuid(),
  -- Always the canonical address, https://www.instagram.com/p/<code>/ or /reel/<code>/, so the
  -- same post cannot be added twice under two spellings.
  url text not null,
  -- Lowest first. The app shows the first six; the numbers need not be consecutive.
  sort_order integer not null default 0,
  -- Filled by the database. Null once that admin's account is gone; the post stays.
  added_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint instagram_posts_url_unique unique (url),
  constraint instagram_posts_url_format
    check (url ~ '^https://www\.instagram\.com/(p|reel)/[A-Za-z0-9_-]+/$'),
  constraint instagram_posts_url_length check (char_length(url) <= 200),
  constraint instagram_posts_sort_order_not_negative check (sort_order >= 0)
);

-- Covers the foreign key, so deleting an account finds its posts quickly.
create index instagram_posts_added_by_idx on public.instagram_posts (added_by);
create index instagram_posts_sort_order_idx on public.instagram_posts (sort_order);

alter table public.instagram_posts enable row level security;

-- Grants ----------------------------------------------------------------------------------------
-- Start from nothing. Everyone reads. A client names the address and the place in the list, never
-- who added it or when; after that only the place can change.

revoke all on table public.instagram_posts from public, anon, authenticated;
grant select on table public.instagram_posts to anon, authenticated;
grant insert (url, sort_order) on table public.instagram_posts to authenticated;
grant update (sort_order) on table public.instagram_posts to authenticated;
grant delete on table public.instagram_posts to authenticated;

-- Policies --------------------------------------------------------------------------------------

create policy "instagram_posts: everyone reads"
  on public.instagram_posts
  for select
  to anon, authenticated
  using (true);

create policy "instagram_posts: admin adds, as themselves"
  on public.instagram_posts
  for insert
  to authenticated
  with check ((select public.is_admin()) and added_by = (select auth.uid()));

create policy "instagram_posts: admin reorders"
  on public.instagram_posts
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "instagram_posts: admin removes"
  on public.instagram_posts
  for delete
  to authenticated
  using ((select public.is_admin()));
