begin;

alter table public.service_requests
  add column if not exists reference text,
  add column if not exists access_token text,
  add column if not exists photo_paths text[] not null default '{}',
  add column if not exists electrician_name text,
  add column if not exists updated_at timestamptz not null default now();

update public.service_requests
set reference = coalesce(reference, 'BO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
    access_token = coalesce(access_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
    photo_paths = case
      when coalesce(array_length(photo_paths, 1), 0) > 0 then photo_paths
      when photo_url is not null and photo_url <> '' then array[photo_url]
      else '{}'::text[]
    end,
    electrician_name = coalesce(electrician_name, assigned_electrician),
    updated_at = coalesce(updated_at, created_at, now());

update public.service_requests
set status = case status
  when 'new' then 'received'
  when 'accepted' then 'review'
  when 'rejected' then 'cancelled'
  when 'converted' then 'assigned'
  else status
end;

alter table public.service_requests
  alter column reference set not null,
  alter column access_token set not null,
  alter column status set default 'received';

create unique index if not exists service_requests_reference_uidx on public.service_requests(reference);
create unique index if not exists service_requests_access_token_uidx on public.service_requests(access_token);

create or replace function public.bo_sync_service_request_fields()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.electrician_name := coalesce(new.electrician_name, new.assigned_electrician);
  else
    if new.assigned_electrician is distinct from old.assigned_electrician then
      new.electrician_name := new.assigned_electrician;
    elsif new.electrician_name is distinct from old.electrician_name then
      new.assigned_electrician := new.electrician_name;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists bo_sync_service_request_fields on public.service_requests;
create trigger bo_sync_service_request_fields
before insert or update on public.service_requests
for each row execute function public.bo_sync_service_request_fields();

drop policy if exists "Public can submit service requests" on public.service_requests;
drop policy if exists "customer_token_can_read_own_request" on public.service_requests;
drop policy if exists "customer_token_can_update_own_photos" on public.service_requests;

create policy "Public can submit service requests"
on public.service_requests
for insert to anon
with check (
  length(access_token) >= 48
  and length(trim(customer_name)) between 2 and 100
  and length(trim(phone)) between 7 and 20
  and length(trim(service)) between 2 and 100
  and length(trim(location)) between 2 and 200
  and (problem is null or length(problem) <= 2000)
);

create policy "customer_token_can_read_own_request"
on public.service_requests
for select to anon
using (
  access_token = (current_setting('request.headers', true)::json ->> 'bo_access_token')
);

create policy "customer_token_can_update_own_photos"
on public.service_requests
for update to anon
using (
  access_token = (current_setting('request.headers', true)::json ->> 'bo_access_token')
)
with check (
  access_token = (current_setting('request.headers', true)::json ->> 'bo_access_token')
);

revoke all privileges on table public.service_requests from anon;
revoke all privileges (
  id, customer_name, phone, service, property_type, location, problem, photo_url,
  status, created_at, job_price, customer_notes, assigned_electrician,
  payment_status, amount_paid, latitude, longitude, reference, access_token,
  photo_paths, electrician_name, updated_at
) on table public.service_requests from anon;

grant insert (
  customer_name, phone, service, property_type, location, problem,
  latitude, longitude, reference, access_token
) on public.service_requests to anon;
grant select (
  id, reference, service, status, electrician_name, created_at,
  latitude, longitude, access_token
) on public.service_requests to anon;
grant update (photo_paths) on public.service_requests to anon;

create table if not exists public.request_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.service_requests(id) on delete cascade,
  sender text not null check (sender in ('customer','business')),
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists request_messages_request_created_idx
  on public.request_messages(request_id, created_at);

create table if not exists public.electrician_locations (
  request_id uuid primary key references public.service_requests(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  sharing_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.request_messages enable row level security;
alter table public.electrician_locations enable row level security;

drop policy if exists "customer_token_can_read_request_messages" on public.request_messages;
create policy "customer_token_can_read_request_messages"
on public.request_messages
for select to anon
using (
  exists (
    select 1 from public.service_requests r
    where r.id = request_messages.request_id
      and r.access_token = (current_setting('request.headers', true)::json ->> 'bo_access_token')
  )
);

drop policy if exists "customer_token_can_send_request_messages" on public.request_messages;
create policy "customer_token_can_send_request_messages"
on public.request_messages
for insert to anon
with check (
  sender = 'customer'
  and exists (
    select 1 from public.service_requests r
    where r.id = request_messages.request_id
      and r.access_token = (current_setting('request.headers', true)::json ->> 'bo_access_token')
  )
);

drop policy if exists "bo_admin_manage_request_messages" on public.request_messages;
create policy "bo_admin_manage_request_messages"
on public.request_messages
for all to authenticated
using (auth.uid() = 'add2067b-4a86-4ec6-a47f-57dda2bfe194'::uuid)
with check (auth.uid() = 'add2067b-4a86-4ec6-a47f-57dda2bfe194'::uuid);

drop policy if exists "customer_token_can_read_electrician_location" on public.electrician_locations;
create policy "customer_token_can_read_electrician_location"
on public.electrician_locations
for select to anon
using (
  exists (
    select 1 from public.service_requests r
    where r.id = electrician_locations.request_id
      and r.access_token = (current_setting('request.headers', true)::json ->> 'bo_access_token')
  )
);

drop policy if exists "bo_admin_manage_electrician_locations" on public.electrician_locations;
create policy "bo_admin_manage_electrician_locations"
on public.electrician_locations
for all to authenticated
using (auth.uid() = 'add2067b-4a86-4ec6-a47f-57dda2bfe194'::uuid)
with check (auth.uid() = 'add2067b-4a86-4ec6-a47f-57dda2bfe194'::uuid);

revoke all on public.request_messages from anon;
grant select (id, request_id, sender, body, created_at) on public.request_messages to anon;
grant insert (request_id, sender, body) on public.request_messages to anon;
grant select, insert, update, delete on public.request_messages to authenticated;

revoke all on public.electrician_locations from anon;
grant select (request_id, lat, lng, sharing_enabled, updated_at) on public.electrician_locations to anon;
grant select, insert, update, delete on public.electrician_locations to authenticated;

drop policy if exists "Public can upload service photos" on storage.objects;
drop policy if exists "Customer can upload photos for own request" on storage.objects;
create policy "Customer can upload photos for own request"
on storage.objects
for insert to anon
with check (
  bucket_id = 'service-photos'
  and exists (
    select 1
    from public.service_requests r
    where r.id::text = (storage.foldername(name))[1]
      and r.access_token = (current_setting('request.headers', true)::json ->> 'bo_access_token')
  )
);

commit;
