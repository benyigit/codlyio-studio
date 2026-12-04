-- Prices, reservations and settlement amounts are supplied only by the Studio runtime.
create table private.model_budget_runtime (
  singleton boolean primary key default true check(singleton),
  secret_hash text not null check(secret_hash ~ '^[0-9a-f]{64}$')
);
create table private.workspace_model_charges (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  actor_id uuid not null,
  run_id text,
  created_at timestamptz not null default clock_timestamp(),
  reserved_micros bigint not null check(reserved_micros >= 0),
  actual_micros bigint check(actual_micros between 0 and reserved_micros)
);
create index workspace_model_charges_by_time on private.workspace_model_charges(workspace_id,created_at);
revoke all on private.model_budget_runtime,private.workspace_model_charges from public,anon,authenticated;

create function private.model_budget_actor(target_workspace_id text, server_proof text, target_run_id text, worker_actor uuid, worker_lease uuid)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if server_proof is null or not exists (
    select from private.model_budget_runtime where singleton
      and secret_hash=encode(sha256(convert_to(server_proof,'UTF8')),'hex')
  ) then raise exception 'Runtime authorization required'; end if;
  if actor is null then
    select j.created_by into actor from public.workspace_background_jobs j where j.workspace_id=target_workspace_id
      and j.run_id=target_run_id and j.created_by=worker_actor and j.status='running'
      and j.lease_token=worker_lease and j.lease_expires_at>clock_timestamp();
  elsif target_run_id is not null or worker_actor is not null or worker_lease is not null then
    raise exception 'Invalid worker scope';
  end if;
  if actor is null or not exists(select from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor)
    then raise exception 'Workspace membership or live job lease required'; end if;
  return actor;
end $$;
revoke all on function private.model_budget_actor(text,text,text,uuid,uuid) from public,anon,authenticated;

create function public.reserve_workspace_model_budget(
  target_workspace_id text, server_proof text, target_run_id text default null, worker_actor uuid default null, worker_lease uuid default null,
  input_micros bigint default null, output_nanos integer default null, requested_tokens integer default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := private.model_budget_actor(target_workspace_id,server_proof,target_run_id,worker_actor,worker_lease);
  limits jsonb; key text; daily numeric; weekly numeric; per_action numeric;
  today timestamptz; week_start timestamptz; day_used numeric; week_used numeric;
  remaining numeric; token_cap integer; amount bigint; charge_id uuid;
begin
  -- The same row is locked by both budget edits and parallel calls from all workspace members.
  select data#>'{settings,budgets}' into limits from public.workspace_snapshots where workspace_id=target_workspace_id for update;
  if not found then raise exception 'Workspace budget settings unavailable'; end if;
  if limits is null or limits='null'::jsonb then limits:='{}'::jsonb; end if;
  if jsonb_typeof(limits)<>'object' then raise exception 'Invalid workspace budget'; end if;
  foreach key in array array['daily','weekly','action'] loop
    if limits ? key and (jsonb_typeof(limits->key)<>'number' or (limits->>key)::numeric<0) then raise exception 'Invalid workspace budget'; end if;
  end loop;
  daily:=floor((limits->>'daily')::numeric*1000000);
  weekly:=floor((limits->>'weekly')::numeric*1000000);
  per_action:=floor((limits->>'action')::numeric*1000000);
  if daily is null and weekly is null and per_action is null then return '{"mode":"unlimited"}'; end if;
  if input_micros is null and output_nanos is null and requested_tokens is null then return '{"mode":"quote"}'; end if;
  if input_micros is null or input_micros not between 0 and 1000000000 or output_nanos is null or output_nanos not between 1 and 1000000
     or requested_tokens is null or requested_tokens not between 16 and 16384 then raise exception 'Invalid model quote'; end if;
  today:=date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC';
  week_start:=date_trunc('week',today at time zone 'UTC') at time zone 'UTC';
  select coalesce(sum(coalesce(actual_micros,reserved_micros)) filter(where created_at>=today),0),
         coalesce(sum(coalesce(actual_micros,reserved_micros)),0)
    into day_used,week_used from private.workspace_model_charges
   where workspace_id=target_workspace_id and created_at>=week_start;
  remaining:=least(daily-day_used,weekly-week_used,per_action);
  token_cap:=least(requested_tokens::numeric,greatest(0,floor((remaining-input_micros)*1000/output_nanos)))::integer;
  if token_cap<16 then return '{"mode":"denied"}'; end if;
  amount:=input_micros+ceil(token_cap::numeric*output_nanos/1000)::bigint;
  insert into private.workspace_model_charges(workspace_id,actor_id,run_id,reserved_micros)
    values(target_workspace_id,actor,target_run_id,amount) returning id into charge_id;
  return jsonb_build_object('mode','reserved','id',charge_id,'maxOutputTokens',token_cap,'reservedMicros',amount);
end $$;

create function public.settle_workspace_model_budget(
  target_workspace_id text,server_proof text,reservation_id uuid,used_micros bigint,
  target_run_id text default null,worker_actor uuid default null,worker_lease uuid default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.model_budget_actor(target_workspace_id,server_proof,target_run_id,worker_actor,worker_lease);
begin
  update private.workspace_model_charges set actual_micros=used_micros
    where workspace_id=target_workspace_id and actor_id=actor and id=reservation_id and run_id is not distinct from target_run_id
      and actual_micros is null and used_micros between 0 and reserved_micros;
  return found;
end $$;

create function public.workspace_model_budget_usage(target_workspace_id text, lookback_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare summary jsonb;
begin
  if auth.uid() is null or not exists(select from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=auth.uid())
    then raise exception 'Workspace membership required'; end if;
  if lookback_days is null or lookback_days not between 1 and 365 then raise exception 'Invalid date range'; end if;
  select jsonb_build_object('currency','USD','settledMicros',coalesce(sum(actual_micros),0),
      'reservedMicros',coalesce(sum(reserved_micros) filter(where actual_micros is null),0),'calls',count(*))
    into summary from private.workspace_model_charges where workspace_id=target_workspace_id and created_at>=now()-make_interval(days=>lookback_days);
  return summary;
end $$;
revoke all on function public.reserve_workspace_model_budget(text,text,text,uuid,uuid,bigint,integer,integer),
                       public.settle_workspace_model_budget(text,text,uuid,bigint,text,uuid,uuid),
                       public.workspace_model_budget_usage(text,integer) from public,anon,authenticated;
grant execute on function public.reserve_workspace_model_budget(text,text,text,uuid,uuid,bigint,integer,integer),
                          public.settle_workspace_model_budget(text,text,uuid,bigint,text,uuid,uuid)
  to anon,authenticated,service_role;
grant execute on function public.workspace_model_budget_usage(text,integer) to authenticated;
