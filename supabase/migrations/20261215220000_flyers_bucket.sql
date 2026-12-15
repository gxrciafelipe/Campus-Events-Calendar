-- Flyer images: anyone opens one by its public URL, only the event's organization and the admin
-- write or list them. PLAN.md sections 3 (abuse protection) and 6 (matrix row 12).
-- Object path: <organization_id>/<event_id>/<random>.webp

-- Bucket ----------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'flyers', 'flyers', true, 1048576, array['image/webp', 'image/jpeg', 'image/png']
);

-- Helper ----------------------------------------------------------------------------------------

-- The organization a flyer path belongs to: its first folder. Null when that is not an id in the
-- form the database writes it, so one oddly named file cannot make a policy fail for everyone.
create function public.flyer_organization_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select substring(
    object_name from '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/'
  )::uuid;
$$;

revoke all on function public.flyer_organization_id(text) from public, anon;
grant execute on function public.flyer_organization_id(text) to authenticated, service_role;

-- Policies --------------------------------------------------------------------------------------
-- Supabase owns storage.objects, has RLS on and grants every command to both API roles, so these
-- policies are the whole protection. Visitors get none: public URLs do not go through RLS.

-- The Storage API reads rows to list files, and before it replaces or removes one.
create policy "flyers: organization and admin list"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'flyers'
    and (
      (select public.is_admin())
      or public.is_org_member(public.flyer_organization_id(name))
    )
  );

create policy "flyers: organization and admin insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'flyers'
    and (
      (select public.is_admin())
      or public.is_org_member(public.flyer_organization_id(name))
    )
  );

-- The check covers the new path, so a file cannot be moved into another organization's folder.
create policy "flyers: organization and admin update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'flyers'
    and (
      (select public.is_admin())
      or public.is_org_member(public.flyer_organization_id(name))
    )
  )
  with check (
    bucket_id = 'flyers'
    and (
      (select public.is_admin())
      or public.is_org_member(public.flyer_organization_id(name))
    )
  );

create policy "flyers: organization and admin delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'flyers'
    and (
      (select public.is_admin())
      or public.is_org_member(public.flyer_organization_id(name))
    )
  );
