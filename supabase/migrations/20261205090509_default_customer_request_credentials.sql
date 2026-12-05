alter table public.service_requests
  alter column reference set default (
    'BO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  ),
  alter column access_token set default (
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  );
