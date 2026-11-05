-- Server-encrypted model credentials. The table lives in a private schema and
-- is never directly accessible through the client Data API.
create table private.employee_model_routes (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  employee_id text not null check (employee_id ~ '^staff-[0-9]+$'),
  provider text not null check (provider in ('OpenAI-compatible','Anthropic','Google Gemini','OpenRouter')),
  model text not null check (length(model) between 1 and 200),
  base_url text not null check (length(base_url) <= 1000),
  encrypted_api_key text check (encrypted_api_key is null or length(encrypted_api_key) <= 20000),
  configured_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, employee_id)
);
alter table private.employee_model_routes enable row level security;
revoke all on private.employee_model_routes from public, anon, authenticated;
grant select, insert, update, delete on private.employee_model_routes to service_role;

create function public.list_employee_model_routes(target_workspace_id text, actor_user_id uuid)
returns table(employee_id text, provider text, model text, base_url text, key_configured boolean, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if actor_user_id is null or not exists (
    select 1 from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor_user_id
  ) then raise exception 'Workspace membership required' using errcode='42501'; end if;
  return query select r.employee_id,r.provider,r.model,r.base_url,(r.encrypted_api_key is not null),r.updated_at
    from private.employee_model_routes r where r.workspace_id=target_workspace_id order by r.employee_id;
end;
$$;

create function public.get_employee_model_route(target_workspace_id text, target_employee_id text, actor_user_id uuid)
returns table(employee_id text, provider text, model text, base_url text, encrypted_api_key text)
language plpgsql security definer set search_path = '' as $$
begin
  if actor_user_id is null or not exists (
    select 1 from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor_user_id
  ) then raise exception 'Workspace membership required' using errcode='42501'; end if;
  return query select r.employee_id,r.provider,r.model,r.base_url,r.encrypted_api_key
    from private.employee_model_routes r where r.workspace_id=target_workspace_id and r.employee_id=target_employee_id;
end;
$$;

create function public.save_employee_model_route(
  target_workspace_id text,target_employee_id text,target_provider text,target_model text,
  target_base_url text,target_encrypted_api_key text,actor_user_id uuid
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if actor_user_id is null or not exists (
    select 1 from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor_user_id and m.role in ('owner','admin')
  ) then raise exception 'Workspace manager access required' using errcode='42501'; end if;
  if target_employee_id !~ '^staff-[0-9]+$' then raise exception 'Invalid employee'; end if;
  if target_provider not in ('OpenAI-compatible','Anthropic','Google Gemini','OpenRouter') then raise exception 'Unsupported cloud provider'; end if;
  if target_model is null or length(target_model) not between 1 and 200 then raise exception 'Invalid model'; end if;
  if target_base_url is null or length(target_base_url)>1000 then raise exception 'Invalid provider URL'; end if;
  if target_encrypted_api_key is not null and length(target_encrypted_api_key)>20000 then raise exception 'Encrypted key is too large'; end if;
  insert into private.employee_model_routes(workspace_id,employee_id,provider,model,base_url,encrypted_api_key,configured_by,updated_at)
  values(target_workspace_id,target_employee_id,target_provider,target_model,target_base_url,target_encrypted_api_key,actor_user_id,now())
  on conflict(workspace_id,employee_id) do update set provider=excluded.provider,model=excluded.model,base_url=excluded.base_url,
    encrypted_api_key=excluded.encrypted_api_key,configured_by=excluded.configured_by,updated_at=now();
end;
$$;

create function public.clear_employee_model_route_key(target_workspace_id text,target_employee_id text,actor_user_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if actor_user_id is null or not exists (
    select 1 from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor_user_id and m.role in ('owner','admin')
  ) then raise exception 'Workspace manager access required' using errcode='42501'; end if;
  update private.employee_model_routes set encrypted_api_key=null,updated_at=now()
    where workspace_id=target_workspace_id and employee_id=target_employee_id;
  get diagnostics affected=row_count;
  return affected=1;
end;
$$;

revoke all on function public.list_employee_model_routes(text,uuid) from public,anon,authenticated;
revoke all on function public.get_employee_model_route(text,text,uuid) from public,anon,authenticated;
revoke all on function public.save_employee_model_route(text,text,text,text,text,text,uuid) from public,anon,authenticated;
revoke all on function public.clear_employee_model_route_key(text,text,uuid) from public,anon,authenticated;
grant execute on function public.list_employee_model_routes(text,uuid) to service_role;
grant execute on function public.get_employee_model_route(text,text,uuid) to service_role;
grant execute on function public.save_employee_model_route(text,text,text,text,text,text,uuid) to service_role;
grant execute on function public.clear_employee_model_route_key(text,text,uuid) to service_role;
