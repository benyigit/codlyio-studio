-- A workspace member may resume only their own run, and queue state stays bounded.
create or replace function public.enqueue_workspace_background_run(target_workspace_id text,target_run_id text,initial_state jsonb,actor_user_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare existing public.workspace_runs%rowtype;
begin
  if auth.uid() is null or actor_user_id is distinct from auth.uid() then raise exception 'Authentication required'; end if;
  if not private.is_workspace_member(target_workspace_id) then raise exception 'Workspace membership required'; end if;
  if target_run_id is null or length(target_run_id) not between 1 and 160 or initial_state is null or jsonb_typeof(initial_state)<>'object' or octet_length(initial_state::text)>=900000 then raise exception 'Invalid run state'; end if;
  if initial_state->>'id' is distinct from target_run_id or jsonb_typeof(initial_state->'tasks') is distinct from 'array' or jsonb_array_length(initial_state->'tasks') not between 1 and 12 then raise exception 'Run ID or task list is invalid'; end if;
  select * into existing from public.workspace_runs r where r.workspace_id=target_workspace_id and r.run_id=target_run_id for update;
  if found and existing.created_by is distinct from actor_user_id then raise exception 'Only the run creator can resume this run'; end if;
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

revoke all on function public.enqueue_workspace_background_run(text,text,jsonb,uuid) from public,anon;
grant execute on function public.enqueue_workspace_background_run(text,text,jsonb,uuid) to authenticated;
