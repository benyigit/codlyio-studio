create or replace function public.receive_studio_job(dispatch_ticket uuid) returns jsonb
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
      select t->>'assigneeId' from jsonb_array_elements(job.run_state->'tasks') t
      union all select q->>'recipient' from jsonb_array_elements(job.run_state->'peerQuestions') q where q->>'status'='pending'));
  if job.run_state ? 'workflowId' then
    select coalesce(jsonb_agg(to_jsonb(recent)), '[]') into recent_work from (
      select left(r.state->>'title',240) as title,r.status,r.updated_at,left(r.state->>'finalReport',350) as summary
      from public.workspace_runs r where r.workspace_id=job.workspace_id and r.run_id<>job.run_id and r.updated_at>now()-interval '7 days'
      order by r.updated_at desc limit 20
    ) recent;
  end if;
  return jsonb_build_object('job',to_jsonb(job),'snapshot',jsonb_build_object('peerRouteIds',(select coalesce(jsonb_agg(r.employee_id),'[]') from private.employee_model_routes r where r.workspace_id=job.workspace_id),'employees',snapshot->'employees','settings',snapshot->'settings',
    'workspaceProfile',snapshot->'workspaceProfile','emergency',snapshot->'emergency','recentWork',recent_work),'routes',routes);
end $$;

-- Only a successful leased worker checkpoint may change server question history.
create table private.studio_peer_history (
  workspace_id text not null, run_id text not null, questions jsonb not null,
  primary key(workspace_id,run_id),
  foreign key(workspace_id,run_id) references public.workspace_runs(workspace_id,run_id) on delete cascade
);
revoke all on private.studio_peer_history from public,anon,authenticated;

create function private.restore_peer_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare history jsonb;
begin
  select questions into history from private.studio_peer_history where workspace_id=new.workspace_id and run_id=new.run_id;
  if history is null then
    new.state:=new.state-'peerQuestions';
  else
    new.state:=jsonb_set(new.state,'{peerQuestions}',history);
  end if;
  return new;
end $$;
revoke all on function private.restore_peer_history() from public,anon,authenticated;
create trigger restore_peer_history before insert or update of state on public.workspace_runs
for each row execute function private.restore_peer_history();

alter function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) set schema private;
revoke all on function private.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;

create function public.save_studio_job_step(target_workspace_id text,target_run_id text,supplied_lease_token uuid,event_key_value text,
  event_type_value text,event_payload jsonb,run_state_value jsonb,actor_user_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if event_type_value in ('peer.asked','peer.closed','peer.answered') then
    perform 1 from public.workspace_background_jobs where workspace_id=target_workspace_id and run_id=target_run_id and status='running'
      and lease_token=supplied_lease_token and lease_expires_at>now() and created_by=actor_user_id for update;
    if not found then raise exception 'Invalid lease' using errcode='42501'; end if;
    if jsonb_typeof(run_state_value->'peerQuestions') is distinct from 'array' then raise exception 'Invalid peer history'; end if;
    insert into private.studio_peer_history values(target_workspace_id,target_run_id,run_state_value->'peerQuestions')
      on conflict(workspace_id,run_id) do update set questions=excluded.questions;
  end if;
  return private.save_studio_job_step(target_workspace_id,target_run_id,supplied_lease_token,event_key_value,event_type_value,event_payload,run_state_value,actor_user_id);
end $$;
revoke all on function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) to anon,service_role;
