begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.bo_sync_customer_from_service_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.customers (full_name, phone, location, gps_coordinates)
  values (
    new.customer_name,
    new.phone,
    new.location,
    case
      when new.latitude is not null and new.longitude is not null
      then new.latitude::text || ', ' || new.longitude::text
      else null
    end
  )
  on conflict ((lower(regexp_replace(phone, '[^0-9+]', '', 'g'))))
  do update set
    full_name = excluded.full_name,
    phone = excluded.phone,
    location = excluded.location,
    gps_coordinates = coalesce(excluded.gps_coordinates, public.customers.gps_coordinates);

  return new;
end;
$$;

revoke all on function private.bo_sync_customer_from_service_request() from public, anon, authenticated;

drop trigger if exists bo_create_customer_from_service_request on public.service_requests;
create trigger bo_create_customer_from_service_request
after insert on public.service_requests
for each row execute function private.bo_sync_customer_from_service_request();

insert into public.customers (full_name, phone, location, gps_coordinates)
select customer_name, phone, location, gps_coordinates
from (
  select distinct on (lower(regexp_replace(r.phone, '[^0-9+]', '', 'g')))
    r.customer_name,
    r.phone,
    r.location,
    case
      when r.latitude is not null and r.longitude is not null
      then r.latitude::text || ', ' || r.longitude::text
      else null
    end as gps_coordinates,
    r.created_at
  from public.service_requests r
  order by lower(regexp_replace(r.phone, '[^0-9+]', '', 'g')), r.created_at desc
) recent
on conflict ((lower(regexp_replace(phone, '[^0-9+]', '', 'g'))))
do update set
  full_name = excluded.full_name,
  phone = excluded.phone,
  location = excluded.location,
  gps_coordinates = coalesce(excluded.gps_coordinates, public.customers.gps_coordinates);

update public.jobs j
set customer_id = c.id
from public.service_requests r
join public.customers c
  on lower(regexp_replace(c.phone, '[^0-9+]', '', 'g')) =
     lower(regexp_replace(r.phone, '[^0-9+]', '', 'g'))
where j.service_request_id = r.id
  and j.customer_id is null;

commit;
