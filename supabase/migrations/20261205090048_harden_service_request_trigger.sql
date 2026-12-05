create or replace function public.bo_sync_service_request_fields()
returns trigger
language plpgsql
set search_path = ''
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
