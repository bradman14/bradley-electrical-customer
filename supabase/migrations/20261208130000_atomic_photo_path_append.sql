-- Atomically append a customer photo path without losing concurrent uploads.
-- The function can only be called by the Edge Function's service-role client.
create or replace function public.bo_append_customer_photo(
  p_request_id uuid,
  p_access_token text,
  p_photo_path text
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
     or p_photo_path is null
     or p_photo_path !~ ('^' || p_request_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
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
  if cardinality(v_photo_paths) >= 5 then return false; end if;
  if p_photo_path = any(v_photo_paths) then
    raise exception 'Photo path is already attached.' using errcode = '23505';
  end if;

  update public.service_requests
  set photo_paths = array_append(v_photo_paths, p_photo_path),
      updated_at = now()
  where id = p_request_id;

  return true;
end;
$$;

revoke all on function public.bo_append_customer_photo(uuid,text,text) from public, anon, authenticated;
grant execute on function public.bo_append_customer_photo(uuid,text,text) to service_role;
