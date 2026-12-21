-- Run against the isolated local harness only. All fixture rows are rolled back.
begin;
do $$
declare
  v_request_id uuid;
  bodies text[];
  senders text[];
begin
  insert into public.service_requests
    (customer_name, customer_phone, phone, service, property_type, location)
  values
    ('Local messaging test', '254700000001', '254700000001',
     'Electrical Repairs', 'House', 'Local test location')
  returning id into v_request_id;

  insert into public.request_messages (request_id, sender, body, created_at)
  values
    (v_request_id, 'customer', 'Local customer message', now()),
    (v_request_id, 'business', 'Local business reply', now() + interval '1 second');

  select array_agg(m.body order by m.created_at, m.id),
         array_agg(m.sender order by m.created_at, m.id)
  into bodies, senders
  from public.request_messages m where m.request_id = v_request_id;

  if bodies is distinct from array['Local customer message', 'Local business reply']
     or senders is distinct from array['customer', 'business'] then
    raise exception 'Conversation persistence or ordering mismatch';
  end if;
end;
$$;
rollback;
