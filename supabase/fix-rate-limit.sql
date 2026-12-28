-- Fix "column reference rate_key is ambiguous" without changing the RPC signature.
create or replace function public.consume_rate_limit(rate_key text, rate_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
  v_rate_key text := rate_key;
  v_rate_limit integer := rate_limit;
begin
  insert into public.rate_limits (rate_key, request_count)
  values (v_rate_key, 1)
  on conflict on constraint rate_limits_pkey do update
    set request_count = public.rate_limits.request_count + 1
    where public.rate_limits.request_count < v_rate_limit
  returning request_count into current_count;

  return current_count is not null and current_count <= v_rate_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer) to service_role;
