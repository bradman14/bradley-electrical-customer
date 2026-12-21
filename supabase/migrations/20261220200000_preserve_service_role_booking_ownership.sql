-- Power-Pilot migration 20261218090000 assigns booking ownership from auth.uid()
-- in a BEFORE INSERT trigger. The bo-api Edge Function inserts with the
-- service-role client after verifying the customer's Supabase session, so
-- auth.uid() is null in that request context. Without this follow-up, the trigger
-- clears the verified customer_user_id and customer_email supplied by bo-api.
--
-- Preserve ownership only for the trusted service_role request context. Direct
-- anon/authenticated inserts keep the existing auth.uid()-enforced ownership
-- behavior, and the stored email is always derived from auth.users rather than
-- trusting a client-supplied address.

begin;

do $$
begin
  if to_regprocedure('public.bo_force_service_request_ownership()') is null
     or not exists (
       select 1
       from pg_trigger
       where tgname = 'bo_force_service_request_ownership'
         and tgrelid = 'public.service_requests'::regclass
         and not tgisinternal
         and tgenabled <> 'D'
         and (tgtype & 7) = 7
     ) then
    raise exception 'Power-Pilot migration 20261218090000 must be applied before this migration.';
  end if;
end $$;

create or replace function public.bo_force_service_request_ownership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    -- Trusted server path: bo-api verifies the customer's JWT before setting
    -- customer_user_id. Re-derive the email from the confirmed auth account.
    if new.customer_user_id is null then
      new.customer_user_id := null;
      new.customer_email := null;
      return new;
    end if;

    select lower(trim(u.email))
      into v_email
      from auth.users u
     where u.id = new.customer_user_id
       and u.email_confirmed_at is not null
       and nullif(trim(u.email), '') is not null;

    if not found then
      -- Missing or unconfirmed accounts never retain ownership.
      new.customer_user_id := null;
      new.customer_email := null;
      return new;
    end if;

    new.customer_email := v_email;
    return new;
  end if;

  if v_uid is null then
    new.customer_user_id := null;
    new.customer_email := null;
  else
    select lower(trim(u.email))
      into v_email
      from auth.users u
     where u.id = v_uid
       and u.email_confirmed_at is not null
       and nullif(trim(u.email), '') is not null;

    if v_email is null then
      new.customer_user_id := null;
      new.customer_email := null;
    else
      new.customer_user_id := v_uid;
      new.customer_email := v_email;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.bo_force_service_request_ownership()
  from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'bo_force_service_request_ownership'
      and tgrelid = 'public.service_requests'::regclass
      and not tgisinternal
      and tgenabled <> 'D'
      and (tgtype & 7) = 7
  ) then
    raise exception 'Booking ownership trigger is missing after migration.';
  end if;
end $$;

commit;
