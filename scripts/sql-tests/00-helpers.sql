-- Small assertion helpers used by the local real-database tests.
-- They are SECURITY INVOKER so dynamic SQL runs with the caller's role/RLS.

create or replace function public._test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'ASSERTION FAILED: %', p_message;
  end if;
end;
$$;

create or replace function public._test_denied(p_sql text, p_message text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERTION FAILED (expected denial): %', p_message;
end;
$$;

create or replace function public._test_error_code(
  p_sql text,
  p_expected_state text,
  p_message text
)
returns void
language plpgsql
as $$
declare
  v_state text;
  v_message text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if v_state <> p_expected_state then
      raise exception 'ASSERTION FAILED: % (expected SQLSTATE %, got %: %)',
        p_message, p_expected_state, v_state, v_message;
    end if;
    return;
  end;
  raise exception 'ASSERTION FAILED (expected SQLSTATE %): %', p_expected_state, p_message;
end;
$$;

create or replace function public._test_zero_rows(p_sql text, p_message text)
returns void
language plpgsql
as $$
declare
  v_count integer;
begin
  execute p_sql;
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'ASSERTION FAILED (expected 0 rows, got %): %', v_count, p_message;
  end if;
end;
$$;

grant execute on function public._test_assert(boolean, text) to public, anon, authenticated, service_role;
grant execute on function public._test_denied(text, text) to public, anon, authenticated, service_role;
grant execute on function public._test_error_code(text, text, text) to public, anon, authenticated, service_role;
grant execute on function public._test_zero_rows(text, text) to public, anon, authenticated, service_role;
