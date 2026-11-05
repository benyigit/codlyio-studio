-- Durable run snapshots and append-only event history, scoped to workspace membership.
create table public.workspace_runs (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  run_id text not null check (length(run_id) between 1 and 160),
  created_by uuid not null references auth.users(id) on delete restrict,
  status text not null check (status in ('planned','running','done','needs_attention','awaiting_approval','cancelled')),
  state jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) < 900000),
  revision bigint not null default 1 check (revision >= 1),
  lease_token uuid,
  lease_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, run_id),
  check ((lease_token is null) = (lease_expires_at is null))
);
create index workspace_runs_recent on public.workspace_runs(workspace_id, updated_at desc);

create table public.workspace_run_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  run_id text not null,
  event_key text not null check (length(event_key) between 1 and 120),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (length(event_type) between 1 and 60),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) < 24000),
  created_at timestamptz not null default now(),
  unique (workspace_id, run_id, event_key),
  foreign key (workspace_id, run_id) references public.workspace_runs(workspace_id, run_id) on delete cascade
);
create index workspace_run_events_recent on public.workspace_run_events(workspace_id, run_id, created_at desc);

alter table public.workspace_runs enable row level security;
alter table public.workspace_run_events enable row level security;
revoke all on public.workspace_runs, public.workspace_run_events from public, anon, authenticated;
grant select on public.workspace_runs, public.workspace_run_events to authenticated;
revoke select on public.workspace_runs from authenticated;
grant select (workspace_id,run_id,created_by,status,state,revision,created_at,updated_at)
  on public.workspace_runs to authenticated;
create policy workspace_runs_read_member on public.workspace_runs for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy workspace_run_events_read_member on public.workspace_run_events for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

create function public.claim_workspace_run(
  target_workspace_id text, target_run_id text, initial_state jsonb, supplied_lease_token uuid
) returns table(claimed boolean, lease_expires_at timestamptz, run_state jsonb)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); run_row public.workspace_runs%rowtype; expires timestamptz := now() + interval '90 seconds';
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  if target_run_id is null or length(target_run_id) not between 1 and 160 then raise exception 'Invalid run ID'; end if;
  if supplied_lease_token is null then raise exception 'A run lease token is required'; end if;
  if initial_state is null or jsonb_typeof(initial_state) <> 'object' or octet_length(initial_state::text) >= 900000 then raise exception 'Invalid or oversized run state'; end if;
  insert into public.workspace_runs(workspace_id,run_id,created_by,status,state)
    values(target_workspace_id,target_run_id,actor,'planned',initial_state)
    on conflict (workspace_id,run_id) do nothing;
  select * into run_row from public.workspace_runs r
    where r.workspace_id=target_workspace_id and r.run_id=target_run_id for update;
  if run_row.status in ('done','cancelled') then
    return query select false,run_row.lease_expires_at,run_row.state;
    return;
  end if;
  if run_row.lease_expires_at > now() and run_row.lease_token = supplied_lease_token then
    return query select true,run_row.lease_expires_at,run_row.state;
    return;
  end if;
  if run_row.lease_expires_at > now() and run_row.lease_token is distinct from supplied_lease_token then
    return query select false,run_row.lease_expires_at,run_row.state;
    return;
  end if;
  update public.workspace_runs r set
    lease_token=supplied_lease_token,
    lease_expires_at=expires,
    status='running',
    state=initial_state,
    revision=r.revision+1,
    updated_at=now()
  where r.workspace_id=target_workspace_id and r.run_id=target_run_id
  returning * into run_row;
  insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
    values(target_workspace_id,target_run_id,'claim:'||supplied_lease_token::text,actor,'run.claimed',jsonb_build_object('leaseExpiresAt',expires))
    on conflict (workspace_id,run_id,event_key) do nothing;
  return query select true,run_row.lease_expires_at,run_row.state;
end;
$$;

create function public.checkpoint_workspace_run(
  target_workspace_id text, target_run_id text, supplied_lease_token uuid,
  event_key_value text, event_type_value text, event_payload jsonb, run_state_value jsonb
) returns table(revision bigint, lease_expires_at timestamptz, run_state jsonb)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); run_row public.workspace_runs%rowtype; inserted_event uuid; next_expiry timestamptz := now() + interval '90 seconds'; next_status text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  if supplied_lease_token is null or event_key_value is null or length(event_key_value) not between 1 and 120 then raise exception 'Invalid lease or event key'; end if;
  if event_type_value is null or length(event_type_value) not between 1 and 60 then raise exception 'Invalid event type'; end if;
  if event_payload is null or jsonb_typeof(event_payload) <> 'object' or octet_length(event_payload::text) >= 24000 then raise exception 'Invalid event payload'; end if;
  if run_state_value is null or jsonb_typeof(run_state_value) <> 'object' or octet_length(run_state_value::text) >= 900000 then raise exception 'Invalid or oversized run state'; end if;
  select * into run_row from public.workspace_runs r where r.workspace_id=target_workspace_id and r.run_id=target_run_id for update;
  if not found or run_row.lease_token is distinct from supplied_lease_token or run_row.lease_expires_at <= now() then raise exception 'Run lease expired or belongs to another session'; end if;
  insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
    values(target_workspace_id,target_run_id,event_key_value,actor,event_type_value,event_payload)
    on conflict (workspace_id,run_id,event_key) do nothing returning id into inserted_event;
  if inserted_event is not null then
    next_status := replace(lower(coalesce(run_state_value->>'status',run_row.status)),' ','_');
    if next_status not in ('planned','running','done','needs_attention','awaiting_approval','cancelled') then raise exception 'Invalid run status'; end if;
    update public.workspace_runs r set status=next_status,state=run_state_value,revision=r.revision+1,lease_expires_at=next_expiry,updated_at=now()
      where r.workspace_id=target_workspace_id and r.run_id=target_run_id returning * into run_row;
  end if;
  return query select run_row.revision,run_row.lease_expires_at,run_row.state;
end;
$$;

create function public.renew_workspace_run_lease(
  target_workspace_id text, target_run_id text, supplied_lease_token uuid
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); expiry timestamptz;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  update public.workspace_runs r set lease_expires_at=now()+interval '90 seconds',updated_at=now()
    where r.workspace_id=target_workspace_id and r.run_id=target_run_id
      and r.lease_token=supplied_lease_token and r.lease_expires_at>now()
    returning r.lease_expires_at into expiry;
  if expiry is null then raise exception 'Run lease expired or belongs to another session'; end if;
  return expiry;
end;
$$;

create function public.release_workspace_run(
  target_workspace_id text, target_run_id text, supplied_lease_token uuid, event_key_value text
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); affected integer;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
    select target_workspace_id,target_run_id,event_key_value,actor,'run.released','{}'::jsonb
    where exists(select 1 from public.workspace_runs r where r.workspace_id=target_workspace_id and r.run_id=target_run_id and r.lease_token=supplied_lease_token)
    on conflict (workspace_id,run_id,event_key) do nothing;
  update public.workspace_runs r set lease_token=null,lease_expires_at=null,revision=r.revision+1,updated_at=now()
    where r.workspace_id=target_workspace_id and r.run_id=target_run_id and r.lease_token=supplied_lease_token;
  get diagnostics affected = row_count;
  return affected=1;
end;
$$;

revoke all on function public.claim_workspace_run(text,text,jsonb,uuid) from public,anon;
revoke all on function public.checkpoint_workspace_run(text,text,uuid,text,text,jsonb,jsonb) from public,anon;
revoke all on function public.renew_workspace_run_lease(text,text,uuid) from public,anon;
revoke all on function public.release_workspace_run(text,text,uuid,text) from public,anon;
grant execute on function public.claim_workspace_run(text,text,jsonb,uuid) to authenticated;
grant execute on function public.checkpoint_workspace_run(text,text,uuid,text,text,jsonb,jsonb) to authenticated;
grant execute on function public.renew_workspace_run_lease(text,text,uuid) to authenticated;
grant execute on function public.release_workspace_run(text,text,uuid,text) to authenticated;
