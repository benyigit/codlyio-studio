-- Server-side, one-task-per-invocation queue for durable goal execution.
create table public.workspace_background_jobs (
  workspace_id text not null,
  run_id text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'queued' check(status in ('queued','running','paused','completed')),
  attempts integer not null default 0 check(attempts between 0 and 1000),
  lease_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(workspace_id,run_id),
  foreign key(workspace_id,run_id) references public.workspace_runs(workspace_id,run_id) on delete cascade,
  check((lease_token is null)=(lease_expires_at is null))
);
create index workspace_background_jobs_ready on public.workspace_background_jobs(next_attempt_at,updated_at) where status in ('queued','running');
alter table public.workspace_background_jobs enable row level security;
revoke all on public.workspace_background_jobs from public,anon,authenticated;
grant select on public.workspace_background_jobs to authenticated;
create policy workspace_background_jobs_read_member on public.workspace_background_jobs for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

create function public.enqueue_workspace_background_run(target_workspace_id text,target_run_id text,initial_state jsonb,actor_user_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare existing public.workspace_runs%rowtype;
begin
  if auth.uid() is null or actor_user_id is distinct from auth.uid() then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  if target_run_id is null or length(target_run_id) not between 1 and 160 or initial_state is null or jsonb_typeof(initial_state)<>'object' or octet_length(initial_state::text)>=900000 then raise exception 'Invalid run state'; end if;
  if initial_state->>'id' is distinct from target_run_id or jsonb_typeof(initial_state->'tasks') is distinct from 'array' then raise exception 'Run ID or task list is invalid'; end if;
  select * into existing from public.workspace_runs r where r.workspace_id=target_workspace_id and r.run_id=target_run_id for update;
  if existing.status in ('done','cancelled') then raise exception 'This run is already finished'; end if;
  insert into public.workspace_runs(workspace_id,run_id,created_by,status,state)
    values(target_workspace_id,target_run_id,actor_user_id,'running',initial_state)
    on conflict(workspace_id,run_id) do update set status='running',state=excluded.state,revision=public.workspace_runs.revision+1,updated_at=now()
    where public.workspace_runs.status not in ('done','cancelled');
  insert into public.workspace_background_jobs(workspace_id,run_id,created_by,status,attempts,lease_token,lease_expires_at,next_attempt_at,updated_at)
    values(target_workspace_id,target_run_id,actor_user_id,'queued',0,null,null,now(),now())
    on conflict(workspace_id,run_id) do update set created_by=excluded.created_by,status='queued',lease_token=null,lease_expires_at=null,next_attempt_at=now(),updated_at=now();
  insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
    values(target_workspace_id,target_run_id,'background-enqueued:'||gen_random_uuid()::text,actor_user_id,'run.queued','{}'::jsonb);
  return true;
end $$;

create function public.claim_next_background_run(supplied_worker_token uuid)
returns table(workspace_id text,run_id text,actor_user_id uuid,run_state jsonb,lease_token uuid,attempt integer)
language plpgsql security definer set search_path='' as $$
declare job public.workspace_background_jobs%rowtype; token uuid:=gen_random_uuid();
begin
  if supplied_worker_token is null then raise exception 'Worker token required'; end if;
  update public.workspace_runs r set status='needs_attention',state=jsonb_set(r.state,'{status}','"Needs attention"'::jsonb),revision=r.revision+1,lease_token=null,lease_expires_at=null,updated_at=now()
    from public.workspace_background_jobs j
    where j.workspace_id=r.workspace_id and j.run_id=r.run_id and j.status='running' and j.lease_expires_at<now() and j.attempts>=5;
  update public.workspace_background_jobs j set status='paused',lease_token=null,lease_expires_at=null,updated_at=now()
    where j.status='running' and j.lease_expires_at<now() and j.attempts>=5;
  select * into job from public.workspace_background_jobs j
    where j.attempts<5 and j.next_attempt_at<=now() and (j.status='queued' or (j.status='running' and j.lease_expires_at<now()))
    order by j.next_attempt_at,j.updated_at for update skip locked limit 1;
  if not found then return; end if;
  update public.workspace_background_jobs j set status='running',attempts=j.attempts+1,lease_token=token,lease_expires_at=now()+interval '90 seconds',updated_at=now()
    where j.workspace_id=job.workspace_id and j.run_id=job.run_id returning * into job;
  return query select job.workspace_id,job.run_id,job.created_by,r.state,job.lease_token,job.attempts
    from public.workspace_runs r where r.workspace_id=job.workspace_id and r.run_id=job.run_id;
end $$;

create function public.checkpoint_background_run(target_workspace_id text,target_run_id text,supplied_lease_token uuid,event_key_value text,event_type_value text,event_payload jsonb,run_state_value jsonb,actor_user_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare job public.workspace_background_jobs%rowtype; next_status text; run_status text;
begin
  select * into job from public.workspace_background_jobs j where j.workspace_id=target_workspace_id and j.run_id=target_run_id for update;
  if not found or job.status<>'running' or job.lease_token is distinct from supplied_lease_token or job.lease_expires_at<=now() then raise exception 'Background lease expired'; end if;
  if actor_user_id is distinct from job.created_by then raise exception 'Actor mismatch'; end if;
  if run_state_value is null or jsonb_typeof(run_state_value)<>'object' or run_state_value->>'id' is distinct from target_run_id or octet_length(run_state_value::text)>=900000 then raise exception 'Invalid run state'; end if;
  run_status:=case lower(coalesce(run_state_value->>'status','running')) when 'done' then 'done' when 'cancelled' then 'cancelled' when 'awaiting approval' then 'awaiting_approval' when 'needs attention' then 'needs_attention' else 'running' end;
  next_status:=case run_status when 'done' then 'completed' when 'awaiting_approval' then 'paused' when 'needs_attention' then 'paused' when 'cancelled' then 'paused' else 'queued' end;
  insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
    values(target_workspace_id,target_run_id,event_key_value,actor_user_id,event_type_value,coalesce(event_payload,'{}'::jsonb)) on conflict(workspace_id,run_id,event_key) do nothing;
  update public.workspace_runs r set state=run_state_value,status=run_status,revision=r.revision+1,lease_token=null,lease_expires_at=null,updated_at=now()
    where r.workspace_id=target_workspace_id and r.run_id=target_run_id;
  update public.workspace_background_jobs j set status=next_status,lease_token=null,lease_expires_at=null,next_attempt_at=now()+case when next_status='queued' then interval '1 second' else interval '100 years' end,updated_at=now()
    where j.workspace_id=target_workspace_id and j.run_id=target_run_id;
  return true;
end $$;

revoke all on function public.enqueue_workspace_background_run(text,text,jsonb,uuid) from public,anon;
revoke all on function public.claim_next_background_run(uuid) from public,anon,authenticated;
revoke all on function public.checkpoint_background_run(text,text,uuid,text,text,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.enqueue_workspace_background_run(text,text,jsonb,uuid) to authenticated;
grant execute on function public.claim_next_background_run(uuid) to service_role;
grant execute on function public.checkpoint_background_run(text,text,uuid,text,text,jsonb,jsonb,uuid) to service_role;
