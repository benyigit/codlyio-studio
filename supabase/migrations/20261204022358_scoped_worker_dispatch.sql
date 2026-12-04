-- The database wakes Vercel with a short-lived one-use ticket. No service-role
-- key is installed in the web app. Each worker sees only its claimed job.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create table private.studio_worker_dispatch (
  token_hash bytea primary key,
  expires_at timestamptz not null
);
revoke all on private.studio_worker_dispatch from public, anon, authenticated;
revoke all on public.workspace_background_jobs from public, anon, authenticated;
grant select (workspace_id, run_id, status, attempts, next_attempt_at, updated_at)
  on public.workspace_background_jobs to authenticated;

-- The queue must not expose unconsumed HTTP tickets to Data API clients.
revoke all on net.http_request_queue from public, anon, authenticated;
revoke all on net._http_response from public, anon, authenticated;

create function private.post_studio_worker_wake() returns void
language plpgsql security definer set search_path = '' as $$
declare ticket uuid := gen_random_uuid();
begin
  insert into private.studio_worker_dispatch values
    (sha256(convert_to(ticket::text,'UTF8')),clock_timestamp()+interval '2 minutes');
  perform net.http_post(url:='https://studio.codlyio.com/api/worker',
    body:=jsonb_build_object('dispatch',ticket),timeout_milliseconds:=60000);
end $$;
revoke all on function private.post_studio_worker_wake() from public,anon,authenticated;

create function private.wake_new_studio_job() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='queued' then perform private.post_studio_worker_wake(); end if;
  return null;
end $$;
revoke all on function private.wake_new_studio_job() from public,anon,authenticated;
create trigger wake_new_studio_job after insert or update of status on public.workspace_background_jobs
for each row execute function private.wake_new_studio_job();

create function private.expire_studio_jobs() returns void
language plpgsql security definer set search_path='' as $$
begin
  -- An interrupted provider request might already have been billed. Leave
  -- the run resumable by its creator rather than sending it twice.
  with expired as (
    update public.workspace_background_jobs set status='paused',lease_token=null,lease_expires_at=null,updated_at=now()
    where status='running' and lease_expires_at<=now() returning workspace_id,run_id
  )
  update public.workspace_runs r set status='needs_attention',lease_token=null,lease_expires_at=null,
    state=r.state||jsonb_build_object('status','Needs attention','error','The worker lost its connection. Review this run before resuming.'),
    revision=r.revision+1,updated_at=now()
  from expired j where j.workspace_id=r.workspace_id and j.run_id=r.run_id;
end $$;
revoke all on function private.expire_studio_jobs() from public,anon,authenticated;

create function public.receive_studio_job(dispatch_ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job record; snapshot jsonb; routes jsonb; recent_work jsonb;
begin
  delete from private.studio_worker_dispatch where token_hash=sha256(convert_to(dispatch_ticket::text,'UTF8')) and expires_at>clock_timestamp();
  if not found then raise exception 'Invalid dispatch' using errcode='42501'; end if;
  perform private.expire_studio_jobs();
  select * into job from public.claim_next_background_run(gen_random_uuid());
  if not found then return null; end if;
  if not exists(select 1 from public.workspace_members m where m.workspace_id=job.workspace_id and m.user_id=job.actor_user_id) then
    perform public.checkpoint_background_run(job.workspace_id,job.run_id,job.lease_token,gen_random_uuid()::text,'run.access_removed','{}',
      job.run_state||jsonb_build_object('status','Needs attention','error','Workspace membership is required.'),job.actor_user_id);
    return null;
  end if;
  select data into snapshot from public.workspace_snapshots where workspace_id=job.workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('employeeId',r.employee_id,'provider',r.provider,'model',r.model,'baseUrl',r.base_url,'ciphertext',r.encrypted_api_key)), '[]') into routes
    from private.employee_model_routes r where r.workspace_id=job.workspace_id and (r.employee_id='staff-0' or r.employee_id in (
      select t->>'assigneeId' from jsonb_array_elements(job.run_state->'tasks') t));
  if job.run_state ? 'workflowId' then
    select coalesce(jsonb_agg(to_jsonb(recent)), '[]') into recent_work from (
      select left(r.state->>'title',240) as title,r.status,r.updated_at,left(r.state->>'finalReport',350) as summary
      from public.workspace_runs r where r.workspace_id=job.workspace_id and r.run_id<>job.run_id and r.updated_at>now()-interval '7 days'
      order by r.updated_at desc limit 20
    ) recent;
  end if;
  return jsonb_build_object('job',to_jsonb(job),'snapshot',jsonb_build_object('employees',snapshot->'employees','settings',snapshot->'settings',
    'workspaceProfile',snapshot->'workspaceProfile','emergency',snapshot->'emergency','recentWork',recent_work),'routes',routes);
end $$;
revoke all on function public.receive_studio_job(uuid) from public,anon,authenticated;
grant execute on function public.receive_studio_job(uuid) to anon;

create function public.save_studio_job_step(target_workspace_id text,target_run_id text,supplied_lease_token uuid,event_key_value text,
  event_type_value text,event_payload jsonb,run_state_value jsonb,actor_user_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare j public.workspace_background_jobs%rowtype;
begin
  select * into j from public.workspace_background_jobs where workspace_id=target_workspace_id and run_id=target_run_id for update;
  if not found or j.status<>'running' or supplied_lease_token is null or j.lease_token is distinct from supplied_lease_token or j.lease_expires_at<=now()
     or j.created_by is distinct from actor_user_id then raise exception 'Invalid lease' using errcode='42501'; end if;
  if run_state_value->>'id' is distinct from target_run_id or octet_length(run_state_value::text)>=900000 then raise exception 'Invalid state'; end if;
  if event_type_value='task.started' then
    insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
      values(target_workspace_id,target_run_id,event_key_value,actor_user_id,event_type_value,coalesce(event_payload,'{}'))
      on conflict(workspace_id,run_id,event_key) do nothing;
    update public.workspace_runs set state=run_state_value,revision=revision+1,updated_at=now() where workspace_id=target_workspace_id and run_id=target_run_id;
    return true;
  end if;
  perform public.checkpoint_background_run(target_workspace_id,target_run_id,supplied_lease_token,event_key_value,event_type_value,event_payload,run_state_value,actor_user_id);
  update public.workspace_background_jobs set attempts=0,next_attempt_at=now() where workspace_id=target_workspace_id and run_id=target_run_id and status='queued';
  return true;
end $$;
revoke all on function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) to anon,service_role;

create function private.recover_studio_queue() returns void
language plpgsql security definer set search_path='' as $$
begin
  delete from private.studio_worker_dispatch where expires_at<=now();
  perform private.expire_studio_jobs();
  if exists(select from public.workspace_background_jobs where status='queued' and next_attempt_at<=now()) then
    perform private.post_studio_worker_wake();
  end if;
end $$;
revoke all on function private.recover_studio_queue() from public,anon,authenticated;
select cron.schedule('codlyio-recover-queue','* * * * *','select private.recover_studio_queue()');

create or replace function public.enqueue_workspace_background_run(target_workspace_id text,target_run_id text,initial_state jsonb,actor_user_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare existing public.workspace_runs%rowtype;
begin
  if auth.uid() is null or actor_user_id is distinct from auth.uid() then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  if target_run_id is null or length(target_run_id) not between 1 and 160 or initial_state is null or jsonb_typeof(initial_state)<>'object' or octet_length(initial_state::text)>=900000 then raise exception 'Invalid run state'; end if;
  if initial_state->>'id' is distinct from target_run_id or jsonb_typeof(initial_state->'tasks') is distinct from 'array' or jsonb_array_length(initial_state->'tasks') not between 1 and 12 then raise exception 'Run ID or task list is invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended(target_workspace_id||':'||target_run_id,0));
  select * into existing from public.workspace_runs r where r.workspace_id=target_workspace_id and r.run_id=target_run_id for update;
  if found and existing.created_by is distinct from actor_user_id then raise exception 'Only the run creator can resume this run'; end if;
  if existing.lease_expires_at>now() or exists(select from public.workspace_background_jobs j where j.workspace_id=target_workspace_id and j.run_id=target_run_id and j.status in ('queued','running')) then return false; end if;
  if existing.status in ('done','cancelled') then raise exception 'This run is already finished'; end if;
  insert into public.workspace_runs(workspace_id,run_id,created_by,status,state)
    values(target_workspace_id,target_run_id,actor_user_id,'running',initial_state)
    on conflict(workspace_id,run_id) do update set status='running',state=excluded.state,revision=public.workspace_runs.revision+1,updated_at=now()
    where public.workspace_runs.created_by=actor_user_id and public.workspace_runs.status not in ('done','cancelled');
  if not found then raise exception 'This run cannot be resumed'; end if;
  insert into public.workspace_background_jobs(workspace_id,run_id,created_by,status,attempts,lease_token,lease_expires_at,next_attempt_at,updated_at)
    values(target_workspace_id,target_run_id,actor_user_id,'queued',0,null,null,now(),now())
    on conflict(workspace_id,run_id) do update set created_by=excluded.created_by,status='queued',attempts=0,lease_token=null,lease_expires_at=null,next_attempt_at=now(),updated_at=now()
    where public.workspace_background_jobs.created_by=actor_user_id;
  if not found then raise exception 'This run cannot be resumed'; end if;
  insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
    values(target_workspace_id,target_run_id,'background-enqueued:'||gen_random_uuid()::text,actor_user_id,'run.queued','{}'::jsonb);
  return true;
end $$;


create or replace function public.claim_workspace_run(target_workspace_id text, target_run_id text, initial_state jsonb, supplied_lease_token uuid
) returns table(claimed boolean, lease_expires_at timestamptz, run_state jsonb)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); run_row public.workspace_runs%rowtype; expires timestamptz := now() + interval '90 seconds';
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  if target_run_id is null or length(target_run_id) not between 1 and 160 then raise exception 'Invalid run ID'; end if;
  if supplied_lease_token is null then raise exception 'A run lease token is required'; end if;
  if initial_state is null or jsonb_typeof(initial_state) <> 'object' or octet_length(initial_state::text) >= 900000 then raise exception 'Invalid or oversized run state'; end if;
  perform pg_advisory_xact_lock(hashtextextended(target_workspace_id||':'||target_run_id,0));
  insert into public.workspace_runs(workspace_id,run_id,created_by,status,state)
    values(target_workspace_id,target_run_id,actor,'planned',initial_state)
    on conflict (workspace_id,run_id) do nothing;
  select * into run_row from public.workspace_runs r
    where r.workspace_id=target_workspace_id and r.run_id=target_run_id for update;
  if run_row.created_by is distinct from actor or exists(select from public.workspace_background_jobs j where j.workspace_id=target_workspace_id and j.run_id=target_run_id and j.status in ('queued','running')) or run_row.status in ('done','cancelled') then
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
