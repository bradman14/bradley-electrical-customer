-- Route public booking and photo uploads through bo-api so Turnstile cannot be bypassed.
drop policy if exists "Public can submit service requests" on public.service_requests;
drop policy if exists "customer_accounts_create_own_requests" on public.service_requests;
drop policy if exists "customer_token_can_update_own_photos" on public.service_requests;
drop policy if exists "Customer can upload photos for own request" on storage.objects;

revoke insert on public.service_requests from anon, authenticated;
revoke insert (
  customer_name, phone, service, property_type, location, problem,
  latitude, longitude, reference, access_token
) on public.service_requests from anon;
revoke update (photo_paths) on public.service_requests from anon;
revoke insert on storage.objects from anon;

create or replace function public.bo_append_customer_photos(
  p_request_id uuid,
  p_access_token text,
  p_photo_paths text[]
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_photo_paths text[];
begin
  if p_request_id is null
     or p_access_token is null
     or length(p_access_token) < 32
     or p_photo_paths is null
     or cardinality(p_photo_paths) < 1
     or cardinality(p_photo_paths) > 5
     or exists (
       select 1
       from unnest(p_photo_paths) as item(path)
       where item.path is null
         or item.path !~ ('^' || p_request_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
     )
     or (select count(distinct item.path) from unnest(p_photo_paths) as item(path)) <> cardinality(p_photo_paths) then
    raise exception 'Invalid customer photo attachment.' using errcode = '22023';
  end if;

  select photo_paths
    into v_photo_paths
  from public.service_requests
  where id = p_request_id
    and access_token = p_access_token
  for update;

  if not found then
    raise exception 'Request not found or access denied.' using errcode = '42501';
  end if;

  v_photo_paths := coalesce(v_photo_paths, '{}'::text[]);
  if cardinality(v_photo_paths) + cardinality(p_photo_paths) > 5 then return false; end if;
  if exists (
    select 1
    from unnest(p_photo_paths) as item(path)
    where item.path = any(v_photo_paths)
  ) then
    raise exception 'Photo path is already attached.' using errcode = '23505';
  end if;

  update public.service_requests
  set photo_paths = array_cat(v_photo_paths, p_photo_paths),
      updated_at = now()
  where id = p_request_id;

  return true;
end;
$$;

revoke all on function public.bo_append_customer_photos(uuid,text,text[]) from public, anon, authenticated;
grant execute on function public.bo_append_customer_photos(uuid,text,text[]) to service_role;
drop function if exists public.bo_append_customer_photo(uuid,text,text);
