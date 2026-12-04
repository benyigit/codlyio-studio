-- Interactive requests run under the user's JWT. The original service-only
-- functions still enforce workspace membership and owner/admin write access.
create function public.list_my_employee_model_routes(target_workspace_id text)
returns table(employee_id text, provider text, model text, base_url text, key_configured boolean, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from public.list_employee_model_routes(target_workspace_id, auth.uid());
$$;

create function public.get_my_employee_model_route(target_workspace_id text, target_employee_id text)
returns table(employee_id text, provider text, model text, base_url text, encrypted_api_key text)
language sql stable security definer set search_path = '' as $$
  select * from public.get_employee_model_route(target_workspace_id, target_employee_id, auth.uid());
$$;

create function public.save_my_employee_model_route(
  target_workspace_id text, target_employee_id text, target_provider text,
  target_model text, target_base_url text, target_encrypted_api_key text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if target_encrypted_api_key is null or target_encrypted_api_key !~ '^v1:[0-9a-f]{24}:[0-9a-f]{32}:[A-Za-z0-9_-]+$' then
    raise exception 'A server-encrypted model key is required' using errcode = '22023';
  end if;
  perform public.save_employee_model_route(
    target_workspace_id, target_employee_id, target_provider, target_model,
    target_base_url, target_encrypted_api_key, auth.uid()
  );
end;
$$;

create function public.clear_my_employee_model_route_key(target_workspace_id text, target_employee_id text)
returns boolean language sql security definer set search_path = '' as $$
  select public.clear_employee_model_route_key(target_workspace_id, target_employee_id, auth.uid());
$$;

revoke all on function public.list_my_employee_model_routes(text) from public, anon;
revoke all on function public.get_my_employee_model_route(text,text) from public, anon;
revoke all on function public.save_my_employee_model_route(text,text,text,text,text,text) from public, anon;
revoke all on function public.clear_my_employee_model_route_key(text,text) from public, anon;
grant execute on function public.list_my_employee_model_routes(text) to authenticated;
grant execute on function public.get_my_employee_model_route(text,text) to authenticated;
grant execute on function public.save_my_employee_model_route(text,text,text,text,text,text) to authenticated;
grant execute on function public.clear_my_employee_model_route_key(text,text) to authenticated;
