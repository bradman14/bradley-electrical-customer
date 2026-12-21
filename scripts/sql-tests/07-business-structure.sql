-- Business-data catalog checks for the fresh local installation.
-- These checks do not establish equivalence with a hosted schema.
do $$
declare
  table_name text;
  expected record;
begin
  foreach table_name in array array[
    'service_requests', 'customers', 'request_messages', 'quotations',
    'invoices', 'document_items', 'payment_history', 'jobs',
    'business_expenses', 'electrician_locations'
  ] loop
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = table_name and c.relkind in ('r', 'p')
    ) then
      raise exception 'Missing business table public.%', table_name;
    end if;
    if not exists (
      select 1 from pg_constraint c
      where c.conrelid = to_regclass(format('public.%I', table_name)) and c.contype = 'p'
    ) then
      raise exception 'Missing primary key on public.%', table_name;
    end if;
    if exists (
      select 1 from pg_constraint c
      where c.conrelid = to_regclass(format('public.%I', table_name))
        and c.contype in ('f', 'c') and not c.convalidated
        -- Power Pilot deliberately adds this FK NOT VALID on a fresh install.
        and not (c.conrelid = 'public.service_requests'::regclass
          and c.conname = 'service_requests_customer_id_fkey' and c.contype = 'f')
        and not (c.conrelid = 'public.jobs'::regclass
          and c.conname = 'jobs_quotation_id_fkey' and c.contype = 'f')
        and not (c.conrelid = 'public.business_expenses'::regclass
          and c.conname = 'business_expenses_job_id_fkey' and c.contype = 'f')
    ) then
      raise exception 'Unvalidated constraint on public.%', table_name;
    end if;
    if exists (
      select 1 from pg_index i
      where i.indrelid = to_regclass(format('public.%I', table_name))
        and (not i.indisvalid or not i.indisready)
    ) then
      raise exception 'Invalid or unready index on public.%', table_name;
    end if;
  end loop;

  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.service_requests'::regclass
      and c.conname = 'service_requests_customer_id_fkey'
      and c.contype = 'f' and not c.convalidated
      and pg_get_constraintdef(c.oid) =
        'FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL NOT VALID'
  ) then
    raise exception 'Expected fresh-install customer FK with ON DELETE SET NULL NOT VALID';
  end if;

  for expected in select * from (values
    ('public.jobs', 'jobs_quotation_id_fkey',
      'FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE SET NULL NOT VALID'),
    ('public.business_expenses', 'business_expenses_job_id_fkey',
      'FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL NOT VALID')
  ) as v(tbl, name, definition) loop
    if not exists (
      select 1 from pg_constraint c where c.conrelid = to_regclass(expected.tbl)
        and c.conname = expected.name and c.contype = 'f' and not c.convalidated
        and pg_get_constraintdef(c.oid) = expected.definition
    ) then
      raise exception 'Unexpected fresh-install FK definition: %.%', expected.tbl, expected.name;
    end if;
  end loop;

  for expected in select * from (values
    ('service_requests', 'id', 'uuid', true),
    ('service_requests', 'reference', 'text', true),
    ('service_requests', 'photo_paths', 'text[]', false),
    ('request_messages', 'id', 'uuid', true),
    ('request_messages', 'request_id', 'uuid', true),
    ('request_messages', 'body', 'text', true),
    ('electrician_locations', 'request_id', 'uuid', true),
    ('electrician_locations', 'lat', 'double precision', true),
    ('electrician_locations', 'lng', 'double precision', true)
  ) as v(tbl, col, typ, required) loop
    if not exists (
      select 1 from pg_attribute a
      where a.attrelid = to_regclass(format('public.%I', expected.tbl))
        and a.attname = expected.col and not a.attisdropped
        and format_type(a.atttypid, a.atttypmod) = expected.typ
        and a.attnotnull = expected.required
    ) then
      raise exception 'Column mismatch: %.% expected % required=%',
        expected.tbl, expected.col, expected.typ, expected.required;
    end if;
  end loop;

  for expected in select * from (values
    ('request_messages', 'request_id', 'service_requests', 'id', 'c'),
    ('electrician_locations', 'request_id', 'service_requests', 'id', 'c')
  ) as v(tbl, col, parent_tbl, parent_col, delete_action) loop
    if not exists (
      select 1 from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
      where c.contype = 'f' and cardinality(c.conkey) = 1
        and c.conrelid = to_regclass(format('public.%I', expected.tbl))
        and c.confrelid = to_regclass(format('public.%I', expected.parent_tbl))
        and a.attname = expected.col and b.attname = expected.parent_col
        and c.confdeltype::text = expected.delete_action
    ) then
      raise exception 'Foreign key mismatch: %.% -> %.%',
        expected.tbl, expected.col, expected.parent_tbl, expected.parent_col;
    end if;
  end loop;

  if not exists (
    select 1 from pg_index i join pg_attribute a
      on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where i.indrelid = 'public.request_messages'::regclass
      and a.attname = 'request_id' and i.indisvalid
  ) then
    raise exception 'Missing leading request_messages.request_id index';
  end if;

  if not exists (
    select 1 from pg_constraint c where c.conrelid = 'public.request_messages'::regclass
      and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%sender%'
      and pg_get_constraintdef(c.oid) like '%customer%'
      and pg_get_constraintdef(c.oid) like '%business%'
  ) then
    raise exception 'Missing request message sender constraint';
  end if;
end;
$$;
